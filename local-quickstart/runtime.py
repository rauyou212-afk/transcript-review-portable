"""One isolated process per model. Only the supervisor outlives an inference."""
import contextlib
import ctypes as c
import hashlib
import json
import math
import os
from pathlib import Path
import re
import secrets
import signal
import subprocess
import sys
import tempfile
import threading
import time

DIR=Path(__file__).resolve().parent
PYTHON=Path(sys.executable)
WINDOWS = os.name == 'nt'
if WINDOWS:
    import msvcrt
else:
    import fcntl
if sys.platform == 'darwin':
    import thermal
    lib=c.CDLL(None,use_errno=True)
    lib.sysctlbyname.argtypes=[c.c_char_p,c.c_void_p,c.POINTER(c.c_size_t),c.c_void_p,c.c_size_t]
    lib.sysctlbyname.restype=c.c_int
THERMAL=('未监测' if WINDOWS else '正常','升温','高热','严重')
MODES={'fire':('prepare','fire'),'qwen':('prepare','qwen'),'moss':('prepare','moss'),
       'meeting':('prepare','moss','dual')}
MAX_BYTES=3*1024**3
MAX_SECONDS=4*60*60



class Stop(Exception):
    pass


def health():
    if WINDOWS:
        # MEMORYSTATUSEX starts with length and memory load, then seven DWORDLONGs.
        info=(c.c_uint64*8)()
        info[0]=c.sizeof(info)
        if not c.windll.kernel32.GlobalMemoryStatusEx(c.byref(info)):
            raise Stop('无法读取 Windows 内存信息。')
        load=info[0]>>32
        return 0,2 if load>=96 or info[2]<512*1024**2 else 1
    if sys.platform!='darwin':raise Stop('当前平台不支持本机推理。')
    state=thermal.state()
    pressure=c.c_int()
    size=c.c_size_t(c.sizeof(pressure))
    code=lib.sysctlbyname(b'kern.memorystatus_vm_pressure_level',c.byref(pressure),c.byref(size),None,0)
    if code or state not in range(4) or pressure.value not in (1,2,4):
        raise Stop('无法读取系统热压力或内存状态，已停止加载模型。')
    return state,pressure.value


def protect(t,m):
    if t>=2:raise Stop('系统热压力升高，已停止任务。等电脑降温后再试。')
    if m!=1:raise Stop('系统内存压力升高，已停止任务。请释放内存后再试。')


def config(mode,duration=None,terms=''):
    if mode not in MODES:raise Stop('不支持的处理方式。')
    try:d=round(float(duration),3)
    except (ValueError,TypeError,OverflowError):raise Stop('录音总时长无效。')
    if not math.isfinite(d) or not .1<=d<=MAX_SECONDS:raise Stop('单次处理 0.1 秒到 4 小时的录音。特别长的文件请先分段。')
    if not isinstance(terms,str) or len(terms)>240:raise Stop('热词太多，请精简到 240 个字以内。')
    terms=re.sub(r'[\s,，、;；]+',', ',re.sub(r'[^\w\s.，、,;；·+-]','',terms)).strip(', ')
    return {'mode':mode,'duration':d,'terms':terms if mode in ('meeting','moss') else ''}


def read(directory,name):
    return json.loads((directory/(name+'.json')).read_text())


@contextlib.contextmanager
def single_model():
    if WINDOWS:
        folder=Path.home()/'.transcript-review-local'
        folder.mkdir(exist_ok=True)
        with (folder/'job.lock').open('a+b') as lock:
            lock.seek(0)
            try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
            except OSError as exc:raise Stop('另一个本机转写任务正在运行。') from exc
            try:yield
            finally:
                lock.seek(0)
                msvcrt.locking(lock.fileno(),msvcrt.LK_UNLCK,1)
        return
    with Path(__file__).open('rb') as fd:
        try:fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError as e:raise Stop('另一个本机转写任务正在运行。') from e
        yield


def environment(folder):
    env={'PATH':'/usr/bin:/bin',
         'LANG':'en_US.UTF-8','HOME':str(folder),'TMPDIR':str(folder)+'/',
         'HF_HOME':str(folder/'hf'),'HF_HUB_OFFLINE':'1','TRANSFORMERS_OFFLINE':'1','HF_HUB_DISABLE_TELEMETRY':'1',
         'PYTHONDONTWRITEBYTECODE':'1','TOKENIZERS_PARALLELISM':'false','PYTHONNOUSERSITE':'1',
         'XDG_CACHE_HOME':str(folder/'cache'),'MPLCONFIGDIR':str(folder/'mpl'),
         'NO_PROXY':'127.0.0.1,localhost','DO_NOT_TRACK':'1',
         'OMP_NUM_THREADS':'1','OPENBLAS_NUM_THREADS':'1','VECLIB_MAXIMUM_THREADS':'1'}
    if WINDOWS:
        for key in ('SystemRoot','WINDIR','COMSPEC','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE'):
            if key in os.environ:env[key]=os.environ[key]
        env.update(PATH=os.pathsep.join([str(PYTHON.parent),str(Path(os.environ['SystemRoot'])/'System32')]),
                   USERPROFILE=str(folder),APPDATA=str(folder),LOCALAPPDATA=str(folder),
                   TEMP=str(folder),TMP=str(folder),TMPDIR=str(folder),TORCH_HOME=str(folder/'torch'),
                   OMP_NUM_THREADS=str(max(1,min(8,(os.cpu_count() or 2)//2))))
    return env


def stop_process(p):
    if p.poll() is not None:return
    if WINDOWS:
        with contextlib.suppress(OSError,subprocess.TimeoutExpired):
            subprocess.run([str(Path(os.environ['SystemRoot'])/'System32'/'taskkill.exe'),
                            '/PID',str(p.pid),'/T','/F'],capture_output=True,timeout=8)
        if p.poll() is None:p.kill()
        p.wait(timeout=8)
        return
    with contextlib.suppress(ProcessLookupError):os.killpg(p.pid,signal.SIGTERM)
    try:p.wait(timeout=45)
    except subprocess.TimeoutExpired:
        with contextlib.suppress(ProcessLookupError):os.killpg(p.pid,signal.SIGKILL)
        p.wait(timeout=8)


class Job:
    def __init__(self,cfg,workspace=None):
        self.id=secrets.token_urlsafe(16)
        self.cfg=cfg
        self.created=time.monotonic()
        self.last_seen=self.created
        self.status='running'
        self.message='正在读取本机文件'
        self.lock=threading.RLock()
        self.cancel=threading.Event()
        self.done=threading.Event()
        self.output=None
        self.cleanup_failed=False
        self.warmest=0
        self.temp=0
        self.mem=1
        self.stage=''
        try:
            self.tmp=tempfile.TemporaryDirectory(prefix='review-session-',dir=workspace)
        except OSError:
            raise Stop('无法创建模型临时目录，已停止。请检查工作区和剩余空间。') from None
        self.folder=Path(self.tmp.name)

    def snapshot(self):
        with self.lock:
            self.last_seen=time.monotonic()
            return dict(id=self.id,status=self.status,mode=self.cfg['mode'],stage=self.stage,
                        message=self.message,thermal=THERMAL[self.temp],warmest=THERMAL[self.warmest],
                        pressure=self.mem,elapsed=int(self.last_seen-self.created),result=self.output,cleanupFailed=self.cleanup_failed)

    def check(self):
        if self.cancel.is_set():raise Stop('已停止本次任务，原稿和标记不变。')
        if time.monotonic()-self.last_seen>360:raise Stop('页面长时间没有响应，已停止任务。')
        self.temp,self.mem=health()
        self.warmest=max(self.warmest,self.temp)
        protect(self.temp,self.mem)
        return self.temp

    def receive(self,stream,n):
        digest=hashlib.sha256()
        with (self.folder/'recording').open('xb') as out:
            while n:
                if self.cancel.is_set():raise Stop('已停止。')
                chunk=stream.read(min(n,1024*1024))
                if not chunk:raise Stop('录音读取中断，请重新选择。')
                n-=len(chunk)
                digest.update(chunk)
                out.write(chunk)
        self.cfg['sha256']=digest.hexdigest()

    def cool(self,seconds=0):
        begin=time.monotonic()
        ready=begin+seconds
        while True:
            now=time.monotonic()
            if self.check():
                self.message='系统升温，等待恢复正常'
                ready=now+10
            elif now>=ready:return
            else:self.message='模型已释放，稍候再继续 · '+str(math.ceil(ready-now))+' 秒'
            if now-begin>300:raise Stop('等待降温超过 5 分钟，已结束本次任务。')
            self.cancel.wait(.5)

    def run_stage(self,stage):
        self.stage=stage
        self.message='正在启动本机任务'
        path=self.folder
        for name in ('hold','rest','progress.json','error.json'):(path/name).unlink(missing_ok=True)
        p=subprocess.Popen([str(PYTHON),'-B','-I','-X','utf8','-u',str(DIR/'worker.py'),stage,str(path)],
                           cwd=path,env=environment(path),start_new_session=not WINDOWS,
                           stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        begin=time.monotonic()
        waiting=0
        ready=0
        try:
            while p.poll() is None:
                now=time.monotonic()
                t=self.check()
                factor=30 if self.cfg.get('torch_device')=='cpu' else 3
                if now-begin>max(600,self.cfg.get('duration',0)*factor+300):raise Stop('处理超时，已释放本次任务。')
                if t==1:
                    if not waiting:
                        (path/'hold').touch()
                        waiting=now
                    ready=now+10
                if waiting:
                    self.message='正在等系统降温，恢复正常后继续'
                    if now-waiting>300 or (now-waiting>10 and not (path/'rest').exists()):
                        raise Stop('系统升温，无法及时暂停，已结束本次任务。')
                    if now>=ready:
                        (path/'hold').unlink(missing_ok=True)
                        waiting=0
                elif (path/'rest').exists():self.message='短暂降温，稍后继续'
                elif (path/'progress.json').exists():self.message=read(path,'progress')['message']
                self.cancel.wait(.4)
            self.check()
            if p.returncode:
                if (path/'error.json').exists():raise Stop(read(path,'error')['message'])
                raise Stop('本机处理进程退出（'+str(p.returncode)+'）。之前的标记和稿件已保留。')
        finally:
            stop_process(p)

    def finish(self,status,message,output=None):
        with self.lock:
            try:self.tmp.cleanup()
            except OSError:
                self.cleanup_failed=True
                message+=' 临时目录未能完整清理。'
            self.output=output
            self.status=status
            self.message=message
            self.cfg={'mode':self.cfg['mode']}
            self.done.set()

    def run(self):
        status='error'
        output=None
        message='无法完成本机处理。'
        try:
            mode=self.cfg['mode']
            with single_model():
                (self.folder/'config.json').write_text(json.dumps(self.cfg,ensure_ascii=False))
                for stage in MODES[mode]:
                    self.cool(5 if stage=='dual' else 0)
                    self.run_stage(stage)
                output=read(self.folder,stage)
                status='done'
                message='已完成，本次模型已释放。'
        except Stop as exc:
            message=str(exc)
            if not self.cancel.is_set() and (self.folder/'moss.json').exists():
                output=read(self.folder,'moss')
                output['warnings'].append(message+' 已保留 MOSS 第一遍结果。')
                status='done'
        except Exception as exc:
            message='本机处理异常（'+type(exc).__name__+'），未改动原稿。'
        finally:
            self.finish(status,message,output)
