// Copies the game's static build into android-app/www, which is what Capacitor puts in the APK.
// The build itself only reads keyboard input, so the phone also gets touch.js, injected into its
// index.html: without it the menus work but the car cannot be driven.
const fs=require("fs"),path=require("path");
const from=path.join(__dirname,"..","web"),to=path.join(__dirname,"www");
fs.rmSync(to,{recursive:true,force:true});
fs.mkdirSync(to,{recursive:true});
// The desktop entry that comes with the build is left out: Capacitor is the entry on Android.
fs.cpSync(from,to,{recursive:true,filter:(src)=>{const rel=path.relative(from,src).split(path.sep)[0];return rel!=="electron"&&rel!=="package.json"}});
fs.copyFileSync(path.join(__dirname,"touch.js"),path.join(to,"touch.js"));
const index=path.join(to,"index.html");
const html=fs.readFileSync(index,"utf8");
if(!html.includes("touch.js"))fs.writeFileSync(index,html.replace("</body>",'<script defer src="touch.js"></script></body>'));
const done=fs.readFileSync(index,"utf8").includes("touch.js");
console.log("android-app/www: "+fs.readdirSync(to).length+" entries, touch overlay "+(done?"added":"MISSING"));
if(!done)process.exit(1);
