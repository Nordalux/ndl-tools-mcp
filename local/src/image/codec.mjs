// Übernommen aus dem Bildkonverter der Webseite (packages/webp-converter/src/codec.mjs im Repo nordalux_webseite),
// ohne Vorschaubild, Einzelbilder und Seitenauswahl.
import {initializeImageMagick, ConfigurationFiles, ImageMagick, MagickFormat, MagickReadSettings, MagickImageCollection, MagickImage, ResourceLimits, ColorSpace, ColorProfile, MagickColors, AlphaAction} from '@imagemagick/magick-wasm';
import srgb from './srgb.mjs';
import UPNG from 'upng-js';
import {inflateSync} from 'node:zlib';
import {ToolError} from '../errors.mjs';
import {identify, LIMITS} from './rules.mjs';

const fail=message=>{throw new ToolError('invalid_image',message);};
let ready;
export function initialize(source) {
  if (!ready) {
    const config=ConfigurationFiles.default;
    config.policy.data = `<policymap><policy domain="delegate" rights="none" pattern="*"/><policy domain="coder" rights="none" pattern="*"/><policy domain="coder" rights="read|write" pattern="{JPEG,PNG,APNG,WEBP,GIF,BMP,HEIC,AVIF,TIFF,ICO,ICON,PSD,RGBA,XC,DNG,CR2,CR3,NEF,ARW,RAF,RW2,ORF,PEF,SRW}"/><policy domain="path" rights="none" pattern="@*"/></policymap>`;
    ready=initializeImageMagick(source, config).then(()=>{
      ResourceLimits.memory=256n*1024n*1024n; ResourceLimits.disk=0n;
      ResourceLimits.width=32768n; ResourceLimits.height=32768n;
      ResourceLimits.listLength=BigInt(LIMITS.frames); ResourceLimits.time=100n;
      ResourceLimits.maxProfileSize=4n*1024n*1024n;
    });
  }
  return ready;
}
function prepare(image, o) {
  image.autoOrient();
  // Retain the ICC profile for correct wide-gamut colours; remove personal metadata.
  let icc=image.getProfile('icc');
  if (icc && image.colorSpace===ColorSpace.CMYK) {
    if (!image.transformColorSpace(new ColorProfile(srgb))) fail('Das CMYK-Farbprofil konnte nicht nach sRGB umgerechnet werden.');
    icc=image.getProfile('icc');
  }
  if (!icc) image.colorSpace=ColorSpace.sRGB;
  image.strip(); if (icc) image.setProfile(icc);
  if (o.width && image.width > o.width) image.resize(o.width, Math.max(1,Math.round(image.height*o.width/image.width)));
  if (image.width>16383 || image.height>16383) fail('WebP erlaubt maximal 16.383 Pixel je Kante. Bitte eine kleinere Maximalbreite wählen.');
  image.quality=o.quality;
  if(o.format==='jpg'){image.backgroundColor=MagickColors.White;image.alpha(AlphaAction.Remove);}
  if(o.format==='png')image.quality=95;
  image.settings.setDefine(MagickFormat.WebP, 'lossless',o.lossless);
  image.settings.setDefine(MagickFormat.WebP, 'method',4);
}
export function convert(bytes, name, o) {
  const format=identify(bytes,name);
  if (format==='pdf' || format==='svg') fail('Dieses Format kann nur die Webseite umwandeln: https://tools.nordalux.de/webp-konverter');
  if (format==='apng') return convertApng(bytes,o);
  const read=new MagickReadSettings();
  // Do not allow a crafted filename to select arbitrary ImageMagick pseudo-formats.
  read.format=({jpeg:'JPEG',png:'PNG',apng:'APNG',gif:'GIF',webp:'WEBP',bmp:'BMP',tiff:'TIFF',ico:'ICO',psd:'PSD',heic:'HEIC',avif:'AVIF'})[format] || format.toUpperCase();
  if (format==='psd') { read.frameIndex=0; read.frameCount=1; }
  const headers=MagickImageCollection.create();
  try {
    headers.ping(bytes,read);
    const pixels=headers.reduce((sum,im)=>sum+im.width*im.height,0);
    if (!headers.length || headers.some(im=>im.width*im.height>LIMITS.pixels) || pixels>LIMITS.totalPixels) fail('Dieses Bild überschreitet das Speicherbudget (32 Megapixel je Bild / 100 Megapixel insgesamt).');
  } finally { headers.dispose(); }
  return ImageMagick.readCollection(bytes,read,images=>finish(images,o,format));
}
function finish(images,o,format) {
  if (images.length>LIMITS.frames) fail('Maximal 200 Frames oder Seiten pro Datei.');
  const animated=images.length>1 && ['gif','webp','apng','avif'].includes(format);
  if (animated && o.format!=='webp') fail('Diese Datei ist animiert. Wähle webp als Zielformat, um die Animation zu erhalten.');
  const target={webp:MagickFormat.WebP,jpg:MagickFormat.Jpeg,png:MagickFormat.Png}[o.format];
  if (animated) {
    const width=images[0].page.width || images[0].width, height=images[0].page.height || images[0].height;
    if (width*height*images.length>LIMITS.totalPixels) fail('Die Animation ist zu groß.');
    images.coalesce();
  }
  for (const im of images) prepare(im,o);
  if (animated) {
    images.resetPage();
    return [{bytes:images.write(target,d=>d.slice()),width:images[0].width,height:images[0].height}];
  }
  return images.map(im=>({bytes:im.write(target,d=>d.slice()),width:im.width,height:im.height}));
}
// UPNG prüft weder Reihenfolge noch entpackte Größe. Deshalb hier vorab, sonst sprengt eine kleine Datei den Speicher.
function checkApng(bytes) {
  const damaged='Beschädigte APNG-Datei.', budget='APNG überschreitet das Frame- oder Speicherbudget.';
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const still=[], frames=[];
  let width, height, bits, end=false;
  for(let p=8;p+12<=bytes.length&&!end;){
    const len=view.getUint32(p);if(len>bytes.length-p-12)fail(damaged);
    const type=String.fromCharCode(...bytes.subarray(p+4,p+8)), data=bytes.subarray(p+8,p+8+len);
    if((type==='IHDR')!==(p===8))fail(damaged);
    if(type==='IHDR'){
      if(len!==13)fail(damaged);
      width=view.getUint32(16);height=view.getUint32(20);
      const depth=data[8], channels={0:1,2:3,3:1,4:2,6:4}[data[9]];
      if(!channels||![1,2,4,8,16].includes(depth)||data[10]!==0||data[11]!==0||data[12]>1)fail(damaged);
      bits=depth*channels;
    }
    if(type==='IDAT')still.push(data);
    if(type==='fdAT'){if(len<4||!frames.length)fail(damaged);frames.at(-1).parts.push(data.subarray(4));}
    if(type==='fcTL'){
      if(len!==26)fail('Ungültiger APNG-Frame.');
      const w=view.getUint32(p+12),h=view.getUint32(p+16),x=view.getUint32(p+20),y=view.getUint32(p+24);
      if(!w||!h||w>width||h>height||x+w>width||y+h>height)fail('Ungültige APNG-Abmessungen.');
      frames.push({w,h,parts:[]});
    }
    end=type==='IEND';
    p+=len+12;
  }
  if(!end)fail(damaged);
  if(!width||!height||!frames.length||frames.length>LIMITS.frames||width*height>LIMITS.pixels||width*height*frames.length>LIMITS.totalPixels)fail(budget);
  for(const {w,h,parts} of [{w:width,h:height,parts:still},...frames])if(parts.length){
    // Filterbytes und Füllbits je Zeile, auch für alle sieben Durchgänge von Adam7.
    const maxOutputLength=Math.ceil(w*h*bits/8)+4*h+64;
    try{inflateSync(Buffer.concat(parts),{maxOutputLength});}
    catch(error){fail(error.code==='ERR_BUFFER_TOO_LARGE'?budget:damaged);}
  }
  return {width,height};
}

function convertApng(bytes,o) {
  const {width:w,height:h}=checkApng(bytes);
  const decoded=UPNG.decode(bytes.slice().buffer),rgba=UPNG.toRGBA8(decoded),images=MagickImageCollection.create();
  try {
    const settings=new MagickReadSettings({format:MagickFormat.Rgba,width:w,height:h,depth:8});
    for(let i=0;i<rgba.length;i++){
      const im=MagickImage.create();im.read(new Uint8Array(rgba[i]),settings);
      im.animationTicksPerSecond=1000;im.animationDelay=Math.round(decoded.frames[i]?.delay ?? 100);
      im.animationIterations=decoded.tabs.acTL?.num_plays || 0;
      images.push(im);
    }
    return finish(images,o,'apng');
  }finally{images.dispose();}
}
