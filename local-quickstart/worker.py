"""Isolated offline worker. Only the parent opens a listener or accepts jobs."""
import json
import math
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
import wave

SR=16000
BLOCK=600


class Problem(Exception):
    pass


def save(path,obj):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=False),encoding='utf-8')
    tmp.replace(path)


def status(msg):
    save(job/'progress.json',{'message':msg})


last_break=time.monotonic()


def rest():
    """Checkpoints never suspend a process with a running Metal command buffer."""
    global last_break
    if (job/'hold').exists() or time.monotonic()-last_break>=12:
        import mlx.core as mx
        mx.synchronize()
        end=time.monotonic()+(4 if time.monotonic()-last_break>=12 else 0)
        (job/'rest').touch()
        while (job/'hold').exists() or time.monotonic()<end:
            time.sleep(.2)
        (job/'rest').unlink(missing_ok=True)
        last_break=time.monotonic()


def prepare():
    status('正在本机整理音频')
    # Disallow playlists, URLs, external subtitle tracks and remote protocols.
    opts=[cfg['ffmpeg'],'-v','error','-nostdin','-threads','1','-filter_threads','1',
          '-protocol_whitelist','file,pipe','-format_whitelist',
          'wav,mp3,aac,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aiff,caf,asf,ac3,avi,mpeg,mpegts,amr',
          '-copyts','-start_at_zero','-i',job/'recording','-map','0:a:0','-vn','-sn','-dn',
          '-af','aresample=async=1:first_pts=0','-ar',str(SR),'-ac','1','-c:a','pcm_s16le',
          '-t',str(cfg['duration']+1),job/'pcm.wav']
    p=subprocess.Popen(opts,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        if p.wait(timeout=300):raise Problem('音频无法解码。请先转成普通 WAV、MP3 或 M4A。')
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()
    with wave.open(str(job/'pcm.wav')) as fi:
        n=fi.getnframes()
    if n<1600 or abs(n/SR-cfg['duration'])>.55:
        raise Problem('录音时长与播放器不符。请检查音轨，或导出 WAV 后再试。')
    return {'frames':n}


def blocks(wav):
    """Bound peak memory. Cut near pauses and namespace all block-local labels."""
    import numpy as np
    n=wav.getnframes()
    start=0
    while n-start>BLOCK*SR:
        first=start+(BLOCK-35)*SR
        wav.setpos(first)
        area=np.frombuffer(wav.readframes(35*SR),dtype='<i2').astype('float32')
        power=np.mean(area.reshape(-1,320)**2,axis=1)
        edges=np.convolve(power,np.ones(20),mode='valid')
        end=first+(int(np.argmin(edges))+10)*320
        yield start,end
        start=end
    yield start,n


def moss(model,wav):
    from mlx_audio.stt.models.moss_transcribe_diarize.moss_transcribe_diarize import TRANSCRIPT_SEGMENT_RE,DEFAULT_PROMPT
    from mlx_lm.sample_utils import make_sampler
    import numpy as np
    prompt=DEFAULT_PROMPT
    if cfg.get('terms'):
        prompt+=' 热词提示：'+cfg['terms']
    rows=[]
    alerts=[]
    spans=list(blocks(wav))
    if len(spans)>1:
        alerts.append('录音按低音量位置分成 '+str(len(spans))+' 段。编号前缀表示分段，每段须独立核对姓名。')
    for i,(lo,hi) in enumerate(spans):
        wav.setpos(lo)
        audio=np.frombuffer(wav.readframes(hi-lo),dtype='<i2').astype('float32')/32768
        dur=len(audio)/SR
        limit=math.ceil(dur*18+256)
        tokens=[]
        title='MOSS 分人 · 第 %d / %d 段'%(i+1,len(spans))
        status(title)
        rest()
        for token,_ in model.stream_generate(audio,max_tokens=limit,sampler=make_sampler(temp=0.),prompt=prompt):
            tokens.append(int(token))
            if len(tokens)%10==0:rest()
            if len(tokens)%100==0:
                status(title+' · 已生成 '+str(len(tokens))+' 个标记')
        raw=model._tokenizer.decode(tokens,skip_special_tokens=True).strip()
        invalid=0
        begin=len(rows)
        for m in TRANSCRIPT_SEGMENT_RE.finditer(raw):
            a,b=float(m['start']),float(m['end'])
            text=m['text'].strip()
            if a>=dur or a>=b or not text:
                invalid+=1
                continue
            label=('%02d/'%(i+1) if len(spans)>1 else '')+m['speaker']
            rows.append(dict(start=round(lo/SR+a,3),end=round(lo/SR+min(b,dur),3),sp=label,text=text))
        if begin==len(rows):
            alerts.append('第 %d 段没有可用发言，请检查是否漏转。'%(i+1))
        if invalid or TRANSCRIPT_SEGMENT_RE.sub('',raw).strip() or len(tokens)>=limit:
            alerts.append('第 %d 段有无法解析或截断的输出，请回听核对。'%(i+1))
        if begin!=len(rows) and hi/SR-max(r['end'] for r in rows[begin:])>max(6,dur*.08):
            alerts.append('第 %d 段尾部有较长的无文字区间，请检查。'%(i+1))
        import mlx.core as mx
        mx.synchronize()
        mx.clear_cache()
    return rows,alerts


SAMPLE_RATE = 16_000
FRAME_MS = 30
FRAME_BYTES = SAMPLE_RATE * FRAME_MS // 1000 * 2
PAUSE_FRAMES = 12
PADDING_FRAMES = 3
MIN_VOICED_FRAMES = 4
MAX_SEGMENT_FRAMES = 400
CUT_SEARCH_FRAMES = 67


def speech_ranges(voiced):
    """Return frame ranges, retaining short pauses inside each speech region."""
    start = previous = None
    count = 0
    regions = []
    for index, speaking in enumerate(voiced):
        if not speaking:
            continue
        if previous is None or index - previous > PAUSE_FRAMES:
            if count >= MIN_VOICED_FRAMES:
                regions.append((start, previous))
            start = index
            count = 0
        previous = index
        count += 1
    if count >= MIN_VOICED_FRAMES:
        regions.append((start, previous))

    for first, last in regions:
        start = max(0, first - PADDING_FRAMES)
        stop = min(len(voiced), last + PADDING_FRAMES + 1)
        while stop - start > MAX_SEGMENT_FRAMES:
            limit = start + MAX_SEGMENT_FRAMES
            # Prefer the middle of an unvoiced run near the window boundary.
            cut = min(
                range(limit - CUT_SEARCH_FRAMES, limit + 1),
                key=lambda i: (sum(voiced[i - 3:i + 3]), -i),
            )
            yield start, cut
            start = cut
        yield start, stop


def pieces(wav):
    # Keep long utterances within short-form AED input. Never use reference cuts.
    import numpy as np
    sr=16000
    i=0
    while len(wav)-i>sr*28:
        j=min(range(i+22*sr,i+27*sr,320),key=lambda p:float(np.mean(wav[p-320:p+320]**2)))
        yield wav[i:j];i=j
    if len(wav)>i:yield wav[i:]

def recognize_fire(model, wav):
    import numpy as np
    import mlx.core as mx
    # For very short fragments, pad with zeros only. Never borrow a neighbor's voice.
    if len(wav)<5120: wav=np.pad(wav,(0,5120-len(wav)))
    result=model.generate(mx.array(wav),beam_size=3)
    out=result.segments[0]
    return dict(text=result.text,conf=out.get('confidence'),tokens=result.generation_tokens,keys=sorted(out))

def load(mode):
    if mode=='qwen':
        from mlx_audio.stt.utils import load_model
        return load_model(Path(cfg['models']['qwen']))
    if mode=='dual':
        # The converted file omits ONLY the two deterministic sine/cosine tables.
        # Use the MLX implementation's own initial values, then check all names and shapes.
        import mlx.core as mx
        from mlx_audio.stt.models.fireredasr2 import Model,ModelConfig
        path=Path(cfg['models']['fire'])
        model=Model(ModelConfig.from_dict(json.loads((path/'config.json').read_text())))
        weights=model.sanitize(mx.load(str(path/'model.safetensors')))
        for block in ('encoder','decoder'):
            name=block+'.positional_encoding.pe'
            weights.setdefault(name,getattr(model,block).positional_encoding.pe)
        model.load_weights(list(weights.items()),strict=True)
        mx.eval(model.parameters());model.eval()
        return Model.post_load_hook(model,path)
    from mlx_audio.stt.utils import load_model
    return load_model(Path(cfg['models']['moss']),strict=True)

def vad_spans(wav):
    """Use peak gain only for detection. Recognition always reads original PCM."""
    import numpy as np
    import webrtcvad
    wav.rewind()
    peak=0
    while block:=wav.readframes(SR*30):
        peak=max(peak,float(np.max(abs(np.frombuffer(block,dtype='<i2').astype('float32')))))
    gain=max(1.,32768*10**(-1/20)/peak) if peak else 1.
    wav.rewind()
    vad=webrtcvad.Vad(2)
    voiced=[]
    while block:=wav.readframes(30*SR):
        rest()
        if gain!=1.:
            block=np.clip(np.rint(np.frombuffer(block,dtype='<i2').astype('float32')*gain),-32768,32767).astype('<i2').tobytes()
        voiced.extend(vad.is_speech(block[i:i+FRAME_BYTES].ljust(FRAME_BYTES,b'\0'),SR) for i in range(0,len(block),FRAME_BYTES))
    return [dict(start=a*FRAME_MS/1000,end=min(b*FRAME_MS/1000,wav.getnframes()/SR),sp=None)
            for a,b in speech_ranges(voiced)]


def transcribe(mode):
    import mlx.core as mx
    import numpy as np
    if not mx.metal.is_available():
        raise Problem('Apple Metal 暂不可用，已停止推理。')
    mx.random.seed(0)
    title={'moss':'MOSS','dual':'FireRed 逐句复听','fire':'FireRed 初稿','qwen':'Qwen3-ASR'}[mode]
    status('正在加载 '+title)
    model=load('dual' if mode=='fire' else mode)
    mx.synchronize()
    rest()
    alerts=[]
    rows=[]
    with wave.open(str(job/'pcm.wav')) as wav:
        if mode=='moss':
            rows,alerts=moss(model,wav)
        else:
            if mode=='dual':
                first=json.loads((job/'moss.json').read_text())
                source=first['rows']
                alerts=first['warnings']
            else:
                status('定位讲话时间')
                source=vad_spans(wav)
            for i,r in enumerate(source):
                rest()
                status(title+' · 第 %d / %d 句'%(i+1,len(source)))
                a=round(r['start']*SR)
                b=round(r['end']*SR)
                if b<=a or a>=wav.getnframes():continue
                wav.setpos(a)
                audio=np.frombuffer(wav.readframes(b-a),dtype='<i2').astype(np.float32)/32768.
                row={**r}
                if mode=='qwen':
                    text=' '.join(model.generate(audio,verbose=False,max_tokens=512).text.split())
                else:
                    parts=[]
                    for part in pieces(audio):
                        rest()
                        parts.append(recognize_fire(model,part)['text'])
                    text=''.join(parts).strip()
                    if mode=='dual':
                        row['moss_text']=r['text']
                if text or mode=='dual':
                    row['text']=text
                    rows.append(row)
                if i%40==39:
                    mx.synchronize()
                    mx.clear_cache()
    mx.synchronize()
    if not rows:raise Problem('没有读到有效发言。请检查录音是否含人声，或换一种转写方式。')
    # Tolerate a tiny encoder-padding discrepancy only at the end of media.
    for r in rows:
        r['end']=min(r['end'],cfg['duration'])
    rows=[r for r in rows if r['start']<r['end']]
    if not rows:raise Problem('没有可用的时间段。')
    return dict(mode=mode,duration=cfg['duration'],sha256=cfg['sha256'],rows=rows,warnings=alerts)


def terminate(*_):
    raise SystemExit(130)


def main():
    global job,cfg
    signal.signal(signal.SIGTERM,terminate)
    os.umask(0o077)
    mode=sys.argv[1]
    job=Path(sys.argv[2]).resolve()
    cfg=json.loads((job/'config.json').read_text())
    if mode=='prepare':out=prepare()
    elif cfg.get('torch_device'):
        if mode!='moss':raise Problem('该入口只支持原版 MOSS。')
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import windows_moss
        try:out=windows_moss.transcribe(cfg,job,blocks,status)
        except ValueError as exc:
            # Only display the launcher's own input checks, never a library's exception details.
            if isinstance(exc, windows_moss.ModelProblem):raise Problem(str(exc)) from None
            raise
    else:out=transcribe(mode)
    save(job/(mode+'.json'),out)


if __name__=='__main__':
    try:
        main()
    except Problem as e:
        save(job/'error.json',{'message':str(e)})
        sys.exit(2)
    except Exception as e:
        # Never serialize transcripts, tokens, model payloads or file paths as diagnostics.
        msg='模型运行中断（'+type(e).__name__+'）。请确认模型目录完整、内存充足且没有别的模型正在运行。'
        save(job/'error.json',{'message':msg})
        sys.exit(1)
