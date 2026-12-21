import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {sdkVersion} from './runtime.js'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n')
const {version,hashes}=JSON.parse(read('manifest.json'))
if(version!==sdkVersion||version!==process.argv[2])throw Error('Unexpected Hoprift SDK version '+version)
for(const [file,expected] of Object.entries(hashes)){
    if(createHash('sha256').update(read(file)).digest('hex')!==expected)throw Error('Modified SDK file '+file)
}
console.log('Hoprift SDK '+version+' verified')
