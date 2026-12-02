// Copies the game's static build into android-app/www, which is what Capacitor puts in the APK.
// The desktop entry that comes with the build is left out: Capacitor is the entry on Android.
const fs=require("fs"),path=require("path");
const from=path.join(__dirname,"..","web"),to=path.join(__dirname,"www");
fs.rmSync(to,{recursive:true,force:true});
fs.mkdirSync(to,{recursive:true});
fs.cpSync(from,to,{recursive:true,filter:(src)=>{const rel=path.relative(from,src).split(path.sep)[0];return rel!=="electron"&&rel!=="package.json"}});
const index=path.join(to,"index.html");
console.log("android-app/www: "+fs.readdirSync(to).length+" entries");
if(!fs.existsSync(index)){console.error("android-app/www has no index.html");process.exit(1)}
