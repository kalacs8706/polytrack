// Finishes the Android project that "cap add android" generates: the game is landscape-only, it
// wants the whole screen, and it should not wear Capacitor's default icon and splash. Run after
// "cap add android" and before the Gradle build; every edit is skipped if it is already there, so
// running it twice is harmless.
const fs=require("fs"),path=require("path");
const root=path.join(__dirname,"android");
const res=path.join(root,"app/src/main/res");
const manifest=path.join(root,"app/src/main/AndroidManifest.xml");
if(!fs.existsSync(manifest))throw new Error("no android project at "+root+" - run \"npx cap add android\" first");
const edit=(file,fn)=>{const before=fs.readFileSync(file,"utf8"),after=fn(before);if(after===before)return false;fs.writeFileSync(file,after);return true};
const report=[];

// Landscape in both directions, so the car is upright whichever way the phone is held.
report.push(["landscape","screenOrientation",edit(manifest,(s)=>s.includes("android:screenOrientation")?s:s.replace(/<activity\b/,'<activity\n            android:screenOrientation="sensorLandscape"'))]);

// Full screen: the game draws its own UI and the status bar only covers the track.
const styles=path.join(res,"values/styles.xml");
report.push(["full screen","windowFullscreen",edit(styles,(s)=>s.includes("android:windowFullscreen")?s:s.replace(/(<style name="AppTheme\.NoActionBar"[\s\S]*?)<\/style>/,(m,body)=>body+'        <item name="android:windowFullscreen">true</item>\n        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>\n    </style>'))]);

// Adaptive icons keep the game's blue behind the artwork instead of the template's white.
const color=path.join(res,"values/ic_launcher_background.xml");
if(fs.existsSync(color))report.push(["icon colour","ic_launcher_background",edit(color,(s)=>s.replace(/#[0-9A-Fa-f]{6}/,"#28346a"))]);

// The launcher icons themselves, committed next to this file so the build needs no image tools.
const icons=path.join(__dirname,"icons");
let copied=0;
if(fs.existsSync(icons)){
for(const dir of fs.readdirSync(icons)){
const target=path.join(res,dir);
fs.mkdirSync(target,{recursive:true});
for(const file of fs.readdirSync(path.join(icons,dir))){fs.copyFileSync(path.join(icons,dir,file),path.join(target,file));copied++}
}}
report.push(["launcher icon","copied icons",copied>0]);

// The template's splash is the Capacitor logo on every screen density; a flat brand colour costs
// nothing and looks like the game rather than like the wrapper.
let splashes=0;
for(const dir of fs.readdirSync(res)){
if(!dir.startsWith("drawable"))continue;
const p=path.join(res,dir,"splash.png");
if(fs.existsSync(p)){fs.rmSync(p);splashes++}
}
if(splashes)fs.writeFileSync(path.join(res,"drawable/splash.xml"),'<?xml version="1.0" encoding="utf-8"?>\n<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n    <item>\n        <color android:color="#28346a"/>\n    </item>\n</layer-list>\n');
report.push(["splash",splashes+" template splash images replaced",true]);

for(const [what,how,ok] of report)console.log((ok?"ok   ":"FAIL ")+what+" ("+how+")");
if(report.some(([, ,ok])=>!ok))process.exit(1);
