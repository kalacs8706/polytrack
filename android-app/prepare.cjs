// Copies the game's static build into android-app/www, which is what Capacitor puts in the APK.
// The desktop entry that comes with the build is left out: Capacitor is the entry on Android.
// The WebView serves it from https://localhost (pinned in capacitor.config.json), so the game's
// localStorage - accounts, settings, saved runs - is the same store on every launch.
const fs=require("fs"),path=require("path");
const from=path.join(__dirname,"..","web"),to=path.join(__dirname,"www");
fs.rmSync(to,{recursive:true,force:true});
fs.mkdirSync(to,{recursive:true});
fs.cpSync(from,to,{recursive:true,filter:(src)=>{const rel=path.relative(from,src).split(path.sep)[0];return rel!=="electron"&&rel!=="package.json"}});
// The APK knows which release it is: the Update tab compares this with GitHub Releases. It can
// only be updated by installing a new APK, which is why the tab offers the download instead.
const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,"..","package.json"),"utf8"));
fs.writeFileSync(path.join(to,"build-info.json"),JSON.stringify({product:"PolyMod",version:String(pkg.version||""),platform:process.argv[2]||"android",commit:String(process.env.GITHUB_SHA||""),builtAt:new Date().toISOString()},null,2)+"\n");
const index=path.join(to,"index.html");
console.log("android-app/www: "+fs.readdirSync(to).length+" entries");
if(!fs.existsSync(index)){console.error("android-app/www has no index.html");process.exit(1)}
// The mod reads PolyTrack's public leaderboard here too: the flag names the API, and the mod
// asks it through CapacitorHttp, which sends the request from the native layer instead of the
// WebView's https://localhost origin that the API refuses. web/index.html already names the
// website's way to that board (the API's passthrough), so the tag is replaced, never doubled.
const html=fs.readFileSync(index,"utf8"),flag='<script id="pt-official-base">window.__ptOfficialBase="https://vps.kodub.com";</script>';
const stamped=/<script id="pt-official-base">[\s\S]*?<\/script>/.test(html)?html.replace(/<script id="pt-official-base">[\s\S]*?<\/script>/,flag):html.replace(/<head[^>]*>/i,(m)=>m+flag);
fs.writeFileSync(index,stamped);
if(!fs.readFileSync(index,"utf8").includes('__ptOfficialBase="https://vps.kodub.com"')){console.error("index.html: could not stamp the official base");process.exit(1)}
