import {createServer} from 'node:http'
import {readdir, stat, readFile} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {join, extname} from 'node:path'
import {fileURLToPath} from 'node:url'

const dir=fileURLToPath(new URL('./feed/', import.meta.url))
const types=new Map(Object.entries({'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webm':'video/webm','.mp4':'video/mp4','.txt':'text/plain'}))
const type=name=>types.get(extname(name).toLowerCase())
async function feed(){
 const files=(await readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()&&type(f.name))
 const rows=await Promise.all(files.map(async ({name})=>{
  const file=join(dir,name)
  const {mtimeMs:time,size}=await stat(file)
  if(!size)return
  return {name,time,size,type:type(name),message:type(name)==='text/plain'?(await readFile(file,'utf8')).trim():undefined}
 }))
 return rows.filter(Boolean).sort((a,b)=>b.time-a.time)
}
createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 try{
  const path=decodeURIComponent(req.url.split('?')[0])
  if(path==='/'){
   res.setHeader('Content-Type','text/html; charset=utf-8')
   return res.end(await readFile(new URL('./index.html',import.meta.url)))
  }
  if(path==='/feed'){
   res.setHeader('Content-Type','application/json')
   return res.end(JSON.stringify(await feed()))
  }
  const name=path.slice(1)
  if(!type(name)||type(name)==='text/plain'||!(await readdir(dir,{withFileTypes:true})).some(f=>f.isFile()&&f.name===name))return res.writeHead(404).end()
  const file=join(dir,name)
  const {size}=await stat(file)
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
  const start=range?Number(range[1]):0,end=Math.min(size-1,Number(range?.[2]||size-1))
  if(start>end)return res.writeHead(416,{'Content-Range':'bytes */'+size}).end()
  res.setHeader('Content-Type',type(name))
  res.setHeader('Accept-Ranges','bytes')
  res.setHeader('Content-Length',end-start+1)
  if(range){
   res.statusCode=206
   res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
  }
  await pipeline(createReadStream(file,{start,end}),res)
 }catch{
  if(!res.headersSent)res.writeHead(503)
  res.end()
 }
}).listen(4191,'127.0.0.1',()=>console.log('http://127.0.0.1:4191/'))


