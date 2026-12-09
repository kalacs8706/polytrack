// Copies the game's static build into desktop/app, which is what the packaged app serves. The
// Electron entry that comes with the build is left out: desktop/main.js is the entry instead.
const fs=require("fs"),path=require("path");
const from=path.join(__dirname,"..","web"),to=path.join(__dirname,"app");
fs.rmSync(to,{recursive:true,force:true});
fs.cpSync(from,to,{recursive:true,filter:(src)=>{const rel=path.relative(from,src).split(path.sep)[0];return rel!=="electron"&&rel!=="package.json"}});
// The packaged app knows which release it is: the Update tab compares this with GitHub Releases.
// The platform is passed in by the build job (win32 / linux); a local package names its own.
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,"..","package.json"),"utf8"));
const platform=process.argv[2]||process.platform;
fs.writeFileSync(path.join(to,"build-info.json"),JSON.stringify({product:"PolyMod",version:String(pkg.version||""),platform:platform,commit:String(process.env.GITHUB_SHA||""),builtAt:new Date().toISOString()},null,2)+"\n");
// The mod reads PolyTrack's public leaderboard through this app's own /pt-official route (see
// official.cjs), and this flag is how it learns where that board is. web/index.html already
// names the website's way to that board (the API's passthrough), so the tag is replaced here
// and never appended: a build must not carry two flags.
const index=path.join(to,"index.html"),flag='<script id="pt-official-base">window.__ptOfficialBase="/pt-official";</script>';
const html=fs.readFileSync(index,"utf8");
const stamped=/<script id="pt-official-base">[\s\S]*?<\/script>/.test(html)?html.replace(/<script id="pt-official-base">[\s\S]*?<\/script>/,flag):html.replace(/<head[^>]*>/i,(m)=>m+flag);
fs.writeFileSync(index,stamped);
if(!fs.readFileSync(index,"utf8").includes('__ptOfficialBase="/pt-official"'))throw new Error("index.html: could not stamp the official base");
const n=fs.readdirSync(to).length;
console.log("desktop/app: copied "+n+" entries from web/ ("+platform+", "+String(pkg.version||"?")+")");
