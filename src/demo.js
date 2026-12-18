/* Original exercise. Integer waveforms keep the exact same WAV across devices. */
const Demo = (()=>{
  const name='双音练习.wav', duration=12;
  const rows=[
    [0.4,2.4,'S01','周五十点开会。','周五十点开会。'],
    [2.8,4.7,'S02','在二号会议室吗？','在一号会议室吗？'],
    [5.1,7.4,'S01','对，在二号会议室。','对，在二号会议室。'],
    [6.9,7.9,'S02','好。','好的。'],
    [8.4,11.5,'S02','我来发会议通知。','我来发会议通知。']
  ];
  function audioFile(){
    const rate=8000, size=duration*rate*2, wav=new DataView(new ArrayBuffer(44+size));
    const letters=(i,s)=>[...s].forEach((c,k)=>wav.setUint8(i+k,c.charCodeAt(0)));
    const u32=(i,v)=>wav.setUint32(i,v,true), u16=(i,v)=>wav.setUint16(i,v,true);
    letters(0,'RIFF');u32(4,size+36);letters(8,'WAVEfmt ');u32(16,16);u16(20,1);u16(22,1);
    u32(24,rate);u32(28,rate*2);u16(32,2);u16(34,16);letters(36,'data');u32(40,size);
    for(const [start,end,sp] of rows){
      const period=sp==='S01'?32:20;
      const length=Math.round((end-start)*rate);
      for(let j=0;j<length;j++){
        const t=j%3200, idx=44+2*(Math.round(start*rate)+j);
        const wave=4*Math.abs(j%period-period/2)-period;
        const gain=Math.max(0,Math.min(160,t,2200-t,length-j));
        wav.setInt16(idx,wav.getInt16(idx,true)+Math.trunc(3400*wave*gain/(160*period)),true);
      }
    }
    return new File([wav.buffer],name,{type:'audio/wav'});
  }
  function tracks(){
    return ['练习稿 A','练习稿 B'].map((title,i)=>({
      name:title,source:title+'.json',kind:'other',checked:true,
      rows:rows.map(r=>({start:r[0],end:r[1],sp:r[2],text:r[3+i]}))
    }));
  }
  return {audioFile,tracks,name};
})();
