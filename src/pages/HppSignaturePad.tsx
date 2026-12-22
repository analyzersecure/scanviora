import { useLanguage } from "../i18n/language";
import { useEffect, useRef, useState, type PointerEvent } from "react";

export type HppSignaturePreview = { image:string; signedBy:string; recordedAt:string };

export default function HppSignaturePad({label,recorded,disabled,onSubmit}:{
  role:"employer"|"employee";label:string;recorded?:HppSignaturePreview;disabled:boolean;
  onSubmit:(image:string,signedBy:string)=>Promise<void>;
}) {
  const { t } = useLanguage();
  const ref = useRef<HTMLCanvasElement|null>(null);
  const drawing = useRef(false);
  const [hasInk,setHasInk] = useState(false);
  const [name,setName] = useState("");
  const [working,setWorking] = useState(false);
  useEffect(()=>{
    const canvas=ref.current;
    if(!canvas)return;
    const ctx=canvas.getContext("2d");
    if(!ctx)return;
    ctx.lineWidth=3;
    ctx.lineJoin="round";
    ctx.lineCap="round";
    ctx.strokeStyle="#14233c";
  },[]);
  const point=(ev:PointerEvent<HTMLCanvasElement>)=>{
    const el=ref.current!;
    const rect=el.getBoundingClientRect();
    return {x:(ev.clientX-rect.left)*(el.width/rect.width),y:(ev.clientY-rect.top)*(el.height/rect.height)};
  };
  const down=(ev:PointerEvent<HTMLCanvasElement>)=>{
    if(disabled)return;
    const el=ref.current!;
    el.setPointerCapture(ev.pointerId);
    const p=point(ev);const ctx=el.getContext("2d");
    ctx?.beginPath();ctx?.moveTo(p.x,p.y);
    drawing.current=true;
  };
  const move=(ev:PointerEvent<HTMLCanvasElement>)=>{
    if(!drawing.current||disabled)return;
    const p=point(ev);const ctx=ref.current!.getContext("2d");
    ctx?.lineTo(p.x,p.y);ctx?.stroke();setHasInk(true);
  };
  const up=()=>{drawing.current=false;};
  const clear=()=>{
    const canvas=ref.current;
    if(canvas)canvas.getContext("2d")?.clearRect(0,0,canvas.width,canvas.height);
    setHasInk(false);
  };
  const submit=async()=>{
    if(!ref.current||!hasInk||name.trim().length<2||disabled)return;
    setWorking(true);
    try{await onSubmit(ref.current.toDataURL("image/png"),name.trim());clear();}
    finally{setWorking(false);}
  };
  return <section className="hpp-sign-pad">
    <strong>{label}</strong>
    {recorded?<div className="hpp-sign-captured">
      <img src={recorded.image} alt="Графическая подпись" />
      <div>{recorded.signedBy}<small>{t("Сохранена:")} {recorded.recordedAt.slice(0,10)}</small></div>
    </div>:null}
    <label className="hpp-sign-name">{t("Имя подписанта")}<input value={name} disabled={disabled||working} onChange={e=>setName(e.target.value)} placeholder="ФИО подписанта"/></label>
    <canvas ref={ref} width={520} height={180} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{touchAction:"none"}} role="img" aria-label={`Поле для подписи: ${label}`}/>
    <div className="hpp-sign-actions">
      <button className="hpp-button hpp-secondary" type="button" onClick={clear} disabled={disabled||working}>{t("Очистить рисунок")}</button>
      <button className="hpp-button hpp-primary" type="button" onClick={()=>void submit()} disabled={disabled||working||!hasInk||name.trim().length<2}>{working?"Сохранение…":"Сохранить подпись"}</button>
    </div>
    <small>{t("Это графическое изображение в черновике, а не проверенная электронная подпись.")}</small>
  </section>;
}
