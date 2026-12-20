export async function audit(page,selector,path){
  await page.screenshot({path})
  const style=await page.addStyleTag({content:'*{-webkit-text-fill-color:transparent!important}'})
  const png=(await page.screenshot()).toString('base64')
  await style.evaluate(el=>el.remove())
  return page.evaluate(async({selector,png})=>{
    const img=new Image()
    img.src='data:image/png;base64,'+png
    await img.decode()
    const canvas=document.createElement('canvas')
    canvas.width=innerWidth;canvas.height=innerHeight
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(img,0,0,innerWidth,innerHeight)
    const findings=[],samples=[]
    const visible=el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true})&&el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0
    const widgets=[...document.querySelectorAll(selector)].filter(visible)
    const name=el=>el.id||el.className||el.innerText?.trim().slice(0,22)||el.tagName
    function box(el,r,label){
      if(r.left< -1||r.top< -1||r.right>innerWidth+1||r.bottom>innerHeight+1)findings.push({type:'offscreen',label})
      for(let p=el;p&&p!==document.body;p=p.parentElement){
        const {overflowX,overflowY}=getComputedStyle(p),b=p.getBoundingClientRect()
        if((overflowX!=='visible'&&(r.left<b.left-1||r.right>b.right+1))||
          (overflowY!=='visible'&&(r.top<b.top-1||r.bottom>b.bottom+1))){
          findings.push({type:'clipped',label,by:name(p)});break
        }
      }
    }
    function lum(rgb){
      const [r,g,b]=rgb.map(c=>c/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      return .2126*r+.7152*g+.0722*b
    }
    for(const [i,el] of widgets.entries()){
      const a=el.getBoundingClientRect()
      box(el.parentElement,a,name(el))
      for(const other of widgets.slice(i+1)){
        if(el.contains(other)||other.contains(el))continue
        const b=other.getBoundingClientRect()
        if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)
          findings.push({type:'overlap',label:name(el),with:name(other)})
      }
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
      for(let t=walker.nextNode();t;t=walker.nextNode()){
        const node=t.parentElement,label=t.nodeValue.trim()
        if(!label||!visible(node)||node.closest('svg'))continue
        const range=document.createRange()
        range.selectNodeContents(t)
        const css=getComputedStyle(node)
        const size=parseFloat(css.fontSize)*node.getBoundingClientRect().height/(node.offsetHeight||1)
        const min=size>=24||(+css.fontWeight>=700&&size>=18.67)?3:4.5
        if(size<11)findings.push({type:'small',label,size:+size.toFixed(1)})
        for(const r of range.getClientRects()){
          if(!r.width||!r.height)continue
          box(node,r,label)
          const rgba=css.color.match(/[\d.]+/g).map(Number)
          let alpha=rgba[3]??1
          for(let p=node;p;p=p.parentElement)alpha*=Number(getComputedStyle(p).opacity)
          const ratios=[]
          for(const k of [.2,.5,.8]){
            const x=r.left+k*r.width,y=r.top+r.height/2
            if(x<0||y<0||x>=innerWidth||y>=innerHeight)continue
            const bg=Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3)
            const a=lum(bg)+.05,b=lum(bg.map((v,i)=>v*(1-alpha)+rgba[i]*alpha))+.05
            ratios.push(Math.max(a,b)/Math.min(a,b))
          }
          if(!ratios.length)continue
          const contrast=Math.min(...ratios)
          const sample={label,contrast:+contrast.toFixed(2),min}
          samples.push(sample)
          if(contrast<min)findings.push({type:'contrast',...sample})
        }
      }
    }
    return {widgets:widgets.length,texts:samples.length,findings,samples}
  },{selector,png})
}
