// A small uncompressed ZIP keeps the exported project offline and dependency-free.
export function projectGuide(hasReport) {
  return [
    "我的街角放映室",
    "",
    "解压整个文件夹，双击 index.html。换一场电影、买两张票，再刷新看看票夹。",
    "用文本编辑器打开 app.js，开头是你写的函数。startBoxOffice 把这些函数接到页面上。",
    "index.html 里是按钮和票面，style.css 决定它们的外观，film-stills.jpg 是票面剧照。请把文件保存在同一个目录。",
    hasReport ? "setupReport 是你独立完成的交班小结。换几笔订单再查看，合计也应更新。" :
      "你已经做完售票窗口。课程里还有一份可选的独立委托，可以给窗口加上交班小结。",
    "",
    "双击 independent.html 打开结课验收《入场计数器》。另建空目录完成自己的网页，在作品上逐项实测，再打开追加的满员需求。中途实作《散场投票牌》也能在同一份手册中复习。"
  ].join("\n");
}

export function downloadProject(files) {
  const encoder = new TextEncoder();
  const records = [], directory = [];
  let offset = 0;
  function header(length) {
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    return {bytes, u16: (at,n) => view.setUint16(at,n,true), u32: (at,n) => view.setUint32(at,n,true)};
  }
  for (const [name,content] of Object.entries(files)) {
    const path = encoder.encode(name);
    const body = typeof content === "string" ? encoder.encode(content) : content;
    let crc = -1;
    for (const byte of body) {
      crc ^= byte;
      for (let bit=0; bit<8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    crc = ~crc;
    const entry = header(30);
    entry.u32(0,0x04034b50); entry.u16(4,20); entry.u16(12,33);
    entry.u32(14,crc); entry.u32(18,body.length); entry.u32(22,body.length); entry.u16(26,path.length);
    const central = header(46);
    central.u32(0,0x02014b50); central.u16(4,20); central.u16(6,20); central.u16(14,33);
    central.u32(16,crc); central.u32(20,body.length); central.u32(24,body.length);
    central.u16(28,path.length); central.u32(42,offset);
    records.push(entry.bytes,path,body);
    directory.push(central.bytes,path);
    offset += 30 + path.length + body.length;
  }
  const end = header(22);
  const count = Object.keys(files).length;
  end.u32(0,0x06054b50); end.u16(8,count); end.u16(10,count);
  end.u32(12,directory.reduce((n,array)=>n+array.length,0)); end.u32(16,offset);
  const url = URL.createObjectURL(new Blob([...records,...directory,end.bytes],{type:"application/zip"}));
  const link = document.createElement("a");
  link.href = url; link.download = "corner-cinema.zip";
  document.body.append(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
