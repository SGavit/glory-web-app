import React, {useEffect,useState,useCallback,useRef,createContext,useContext} from "react";
import defaultSongCover from "../assets/default-song-cover.png";
import {createPortal} from "react-dom";
import {HashRouter,Routes,Route,Navigate,NavLink,Link,useNavigate,useParams,useLocation,useSearchParams} from "react-router-dom";
import {onAuthStateChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,signInWithPopup,GoogleAuthProvider,signOut} from "firebase/auth";
import {ref,onValue,get,set,update,push,remove,query,orderByChild,equalTo} from "firebase/database";
import {normalizeSong as norm,normalizeTaxonomyValue as taxonomyNormalize,taxonomyKey,uniqueTaxonomyValues,mergeTaxonomyOptions,checkDuplicateSongs,DEFAULT_CATEGORIES,DEFAULT_LANGUAGES} from "./songData";
import {saveSongToFirebase,allocateNextSongNo} from "./songRepository";
import SongEditorWorkspace from "./SongEditorWorkspace";
import LoadingIndicator from "../components/LoadingIndicator";
import {auth,database} from "../firebaseConfig";
import "./cms.css";
const Ctx=createContext(null), useAuth=()=>useContext(Ctx);
const ThemeCtx=createContext(null), useTheme=()=>useContext(ThemeCtx);
function ThemeProvider({children}){
 const [theme,setThemeState]=useState(()=>{try{const saved=localStorage.getItem("glory-cms-theme");if(saved==="dark"||saved==="light")return saved;return window.matchMedia?.("(prefers-color-scheme: dark)").matches?"dark":"light";}catch{return "light";}});
 const setTheme=next=>setThemeState(current=>{const value=typeof next==="function"?next(current):next;try{localStorage.setItem("glory-cms-theme",value);}catch{}return value;});
 useEffect(()=>{
  const color=theme==="dark"?"#0B1220":"#F6F8FC";
  document.querySelectorAll('meta[name="theme-color"]').forEach(meta=>meta.setAttribute("content",color));
 },[theme]);
 useEffect(()=>{
  const media=window.matchMedia?.("(prefers-color-scheme: dark)");
  if(!media)return;
  const sync=()=>{try{const saved=localStorage.getItem("glory-cms-theme");if(saved!=="dark"&&saved!=="light")setThemeState(media.matches?"dark":"light");}catch{}};
  media.addEventListener?.("change",sync);
  return ()=>media.removeEventListener?.("change",sync);
 },[]);
 return <ThemeCtx.Provider value={{theme,setTheme}}><div className="app-theme" data-theme={theme}>{children}</div></ThemeCtx.Provider>;
}
function ThemeIcon({theme}){const isDark=theme==="dark";return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{isDark?<path d="M20.2 15.4A8.5 8.5 0 0 1 8.6 3.8 8.5 8.5 0 1 0 20.2 15.4Z"/>:<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></>}</svg>;}
function ThemeToggle(){const {theme,setTheme}=useTheme();const toDark=theme==="light";return <button className="theme-toggle" type="button" onClick={()=>setTheme(t=>t==="light"?"dark":"light")} aria-label={toDark?"Switch to dark theme":"Switch to light theme"} title={toDark?"Switch to dark theme":"Switch to light theme"}><ThemeIcon theme={theme}/><small>{toDark?"Dark":"Light"}</small></button>;}
function PublicThemeToggle(){const {theme,setTheme}=useTheme();const toDark=theme==="light";return <button className="public-theme-toggle" type="button" onClick={()=>setTheme(t=>t==="light"?"dark":"light")} aria-label={toDark?"Switch to dark theme":"Switch to light theme"} title={toDark?"Switch to dark theme":"Switch to light theme"}><ThemeIcon theme={theme}/></button>;}
function ReaderThemeToggle(){const {theme,setTheme}=useTheme();const toDark=theme==="light";return <button className="theme-toggle reader-theme-toggle" type="button" onClick={()=>setTheme(t=>t==="light"?"dark":"light")} aria-label={toDark?"Switch to dark theme":"Switch to light theme"} title={toDark?"Switch to dark theme":"Switch to light theme"}><ThemeIcon theme={theme}/></button>;}
const perms={SUPER_ADMIN:["read","create","edit","publish","archive","taxonomy","reports","resolve","roles","announce","settings","dailyVerses"],ADMIN:["read","create","edit","publish","archive","taxonomy","reports","resolve","announce","settings","dailyVerses"],CONTENT_MANAGER:["read","create","edit","reports"],USER:[]};
const can=(r,p)=>(perms[r]||[]).includes(p), labels={SUPER_ADMIN:"Super Admin",ADMIN:"Admin",CONTENT_MANAGER:"Content Manager",USER:"Member"};
const arr=v=>Array.isArray(v)?v:v&&typeof v==="object"?Object.values(v):[];
const stamp=()=>Date.now();
function getYouTubeVideoId(value){
 const raw=String(value||"").trim();if(!raw)return "";
 try{
  const url=new URL(raw);
  const host=url.hostname.toLowerCase().replace(/^www\./,"");
  if(!["youtube.com","m.youtube.com","music.youtube.com","youtu.be"].includes(host))return "";
  let id="";
  if(host==="youtu.be")id=url.pathname.split("/").filter(Boolean)[0]||"";
  else if(url.pathname==="/watch")id=url.searchParams.get("v")||"";
  else {const parts=url.pathname.split("/").filter(Boolean);if(["embed","shorts","live"].includes(parts[0]))id=parts[1]||"";}
  return /^[A-Za-z0-9_-]{11}$/.test(id)?id:"";
 }catch{return "";}
}
function getYouTubeThumbnail(value){const id=getYouTubeVideoId(value);return id?`https://img.youtube.com/vi/${id}/hqdefault.jpg`:"";}
function getDefaultSongCover(){return defaultSongCover;}
function getSongListCover(song){return getYouTubeVideoId(song?.youtubeUrl)?getYouTubeThumbnail(song.youtubeUrl):getDefaultSongCover();}
function handleSongThumbnailError(event){event.currentTarget.style.visibility="hidden";}
function usePublicSongs(enabled=true){
 const [value,setValue]=useState(null),[error,setError]=useState("");
 useEffect(()=>{
  if(!enabled)return;
  const publicQuery=query(ref(database,"songs"),orderByChild("statusVisibility"),equalTo("PUBLISHED_PUBLIC"));
  return onValue(publicQuery,s=>{setValue(s.val());setError("");},e=>setError(e.message));
 },[enabled]);
 return {value,error};
}
function useData(path,enabled=true){const [value,setValue]=useState(null),[error,setError]=useState(""),[loaded,setLoaded]=useState(false);useEffect(()=>{if(!enabled){setLoaded(false);setValue(null);setError("");return;}setLoaded(false);setError("");return onValue(ref(database,path),s=>{setValue(s.val());setError("");setLoaded(true);},e=>{setError(e.message);setLoaded(true);});},[path,enabled]);return {value,error,loaded};}
function Provider({children}){const [user,setUser]=useState(null),[role,setRole]=useState("USER"),[loading,setLoading]=useState(true);useEffect(()=>onAuthStateChanged(auth,async u=>{setUser(u);if(u){try{const [r,p]=await Promise.all([get(ref(database,"roles/"+u.uid)),get(ref(database,"users/"+u.uid))]);let x=r.val(),profile=p.val(),resolvedRole=String((typeof x==="string"?x:x?.role)||"USER").toUpperCase();setRole(resolvedRole);if(!profile){try{await set(ref(database,"users/"+u.uid),{uid:u.uid,email:u.email||"",displayName:u.displayName||u.email?.split("@")[0]||"Glory member",createdAt:stamp(),lastSeenAt:stamp()});}catch(error){console.warn("Could not create the user profile; check Firebase users-path rules.",error.message);}}else{try{await update(ref(database,"users/"+u.uid),{email:u.email||profile.email||"",displayName:u.displayName||profile.displayName||u.email?.split("@")[0]||"Glory member",lastSeenAt:stamp()});}catch(error){console.warn("Could not refresh the user profile; check Firebase users-path rules.",error.message);}}}catch{setRole("USER");}}else setRole("USER");setLoading(false);}),[]);return <Ctx.Provider value={{user,role,loading,can:p=>can(role,p),logout:()=>signOut(auth)}}>{children}</Ctx.Provider>;}
function getAuthErrorMessage(e){
 const code=e?.code||"";
 const messages={
  "auth/popup-closed-by-user":"Google sign-in was cancelled. Please try again.",
  "auth/popup-blocked":"Your browser blocked the sign-in popup. Allow popups for this site and retry.",
  "auth/unauthorized-domain":"This website domain is not authorized for Firebase Google sign-in. Add it in Firebase Authentication → Settings → Authorized domains.",
  "auth/account-exists-with-different-credential":"This email already uses another sign-in method. Sign in using that method first.",
  "auth/network-request-failed":"A network error interrupted sign-in. Check your connection and try again.",
  "auth/web-storage-unsupported":"This browser is blocking the storage required for Google sign-in. Open the site in Chrome or Safari and allow cookies/site data.",
  "auth/operation-not-supported-in-this-environment":"Google sign-in is not supported in this browser. Open the site in Chrome or Safari.",
  "auth/operation-not-allowed":"Google sign-in is not enabled for this Firebase project. Enable the Google provider in Firebase Authentication.",
  "auth/cancelled-popup-request":"Another Google sign-in request is already in progress. Please wait and try again."
 };
 return messages[code]||e?.message||"Sign-in failed. Please try again.";
}
function isEmbeddedBrowser(){
 const ua=navigator.userAgent||"";
 return /(FBAN|FBAV|Instagram|Line\/|LinkedInApp|Twitter|TikTok|Snapchat|; wv\)|\bwv\b)/i.test(ua);
}
function Login(){
 const {user,role,loading}=useAuth(),[email,E]=useState(""),[password,P]=useState(""),[mode,M]=useState(false),[error,Err]=useState(""),[busy,B]=useState(false);
 const embedded=isEmbeddedBrowser();
 if(loading)return <div className="boot"><LoadingIndicator label="Checking your Glory account…" /></div>;
 if(user&&can(role,"read"))return <Navigate to="/admin/dashboard" replace/>;
 const run=async fn=>{B(true);Err("");try{await fn();}catch(e){Err(getAuthErrorMessage(e));}finally{B(false);}};
 const googleSignIn=()=>run(()=>signInWithPopup(auth,new GoogleAuthProvider()));
 return <main className="login-screen"><div className="login-theme-toggle"><ThemeToggle/></div><section className="login-art"><img className="login-brand-icon" src={`${process.env.PUBLIC_URL}/glory-logo.svg`} alt="Glory logo" /><span className="eyebrow">GLORY CONTENT STUDIO</span><h1>Every song.<br/>In harmony.</h1><p>A thoughtful workspace for worship lyrics, chords and the people who care for them.</p><small>GLORY · WORSHIP LIBRARY</small></section><section className="login-panel"><div className="login-form"><span className="eyebrow">WELCOME</span><h2>{mode?"Create your account":"Sign in to Glory"}</h2><p className="muted">Use your authorized content account to continue.</p>{user&&!can(role,"read")&&<><div className="error-box" role="alert">You are signed in, but CMS access has not been assigned to this account. Ask a Glory administrator to assign a role.</div><Link className="text-btn" to="/">Return to public library</Link><button type="button" className="text-btn" onClick={()=>signOut(auth)}>Sign out to use another account</button></>}{embedded&&<div className="error-box" role="status">Google sign-in may be blocked inside this in-app browser. Open this page directly in Chrome (Android) or Safari (iPhone/iPad), then try again.</div>}<button className="secondary-btn full" disabled={busy||!!user||embedded} onClick={googleSignIn}>{busy?"Connecting to Google…":"G　Continue with Google"}</button>{error&&<p className="error-box" role="alert">{error}</p>}<div className="or">or use email</div><form onSubmit={e=>{e.preventDefault();run(()=>mode?createUserWithEmailAndPassword(auth,email,password):signInWithEmailAndPassword(auth,email,password));}}><label>Email<input type="email" value={email} onChange={e=>E(e.target.value)} required/></label><label>Password<input type="password" value={password} onChange={e=>P(e.target.value)} minLength="6" required/></label><button className="primary-btn full" disabled={busy||!!user}>{busy?"Please wait…":mode?"Create account":"Sign in"}</button></form><button className="text-btn" disabled={busy||!!user} onClick={()=>M(!mode)}>{mode?"Already registered? Sign in":"Create account"}</button><small className="tiny-note">Account creation does not grant CMS access. An administrator must assign a role.</small></div></section></main>;
}
function Guard({permission="read",children}){const {user,role,loading}=useAuth();if(loading)return <div className="boot"><LoadingIndicator label="Loading Glory…" /></div>;if(!user)return <Navigate to="/login" replace/>;if(!can(role,permission))return <div className="denied"><h2>CMS access not assigned</h2><p>Your account is still signed in. You can continue using the public Glory library.</p><Link className="primary-btn" to="/">Return to public library</Link></div>;return children;}
const groups=[["WORKSPACE",[["dashboard","Overview","◫"],["songs","Song library","♫"],["reports","Corrections","◎"]]],["LIBRARY SETUP", [["taxonomy","Categories & languages","▦"],["daily-verses","Daily verses","✦"],["announcements","Announcements","◈"]]],["ADMINISTRATION", [["users","People & roles","♙"],["settings","System settings","⚙"]]]];
function Shell({children}){
 const {user,role,logout}=useAuth(),{theme}=useTheme(),[open,O]=useState(false),loc=useLocation(),seg=loc.pathname.split("/")[2]||"dashboard",titles={dashboard:"Overview",songs:"Song library",reports:"Corrections",taxonomy:"Categories & languages",users:"People & roles",announcements:"Announcements",settings:"System settings","daily-verses":"Daily verses",new:"Create song",edit:"Edit song",history:"Version history"};
 useEffect(()=>{O(false);},[loc.pathname]);
 return <div className="shell" data-theme={theme}>
  <aside className={"sidebar "+(open?"show":"")}>
   <div className="brand"><img className="cms-brand-icon" src={`${process.env.PUBLIC_URL}/glory-logo.svg`} alt="" /><div><b>Glory</b><small>CONTENT STUDIO</small></div><button className="close" aria-label="Close navigation" onClick={()=>O(false)}>×</button></div>
   <div className="workspace"><span className="workspace-dot"/> Worship library <span className="workspace-chevron">⌄</span></div>
   <nav className="sidebar-nav" aria-label="CMS navigation">{groups.map(g=><div className="nav-group" key={g[0]}><small>{g[0]}</small>{g[1].filter(x=>(x[0]!=="users"||can(role,"roles"))&&(x[0]!=="daily-verses"||can(role,"dailyVerses"))).map(x=><NavLink onClick={()=>O(false)} className={({isActive})=>isActive?"nav active":"nav"} to={"/admin/"+x[0]} key={x[0]}><i aria-hidden="true">{x[2]}</i><span>{x[1]}</span></NavLink>)}</div>)}</nav>
   <div className="side-bottom"><div className="sidebar-help"><b>Keep the library in tune.</b><Link to="/admin/reports">Review corrections <span>→</span></Link></div><div className="profile"><span className="profile-avatar">{(user.displayName||user.email||"G")[0].toUpperCase()}</span><div className="profile-copy"><b>{user.displayName||user.email}</b><small>{labels[role]||role}</small></div><button className="signout-btn" onClick={logout} aria-label="Sign out" title="Sign out"><span>↗</span><small>Sign out</small></button></div></div>
  </aside>
  {open&&<button className="scrim" aria-label="Close navigation" onClick={()=>O(false)}/>}
  <main className="main"><header className="topbar"><button className="menu" aria-label="Open navigation" onClick={()=>O(true)}>☰</button><span className="breadcrumb">Glory <span>/</span> <b>{titles[seg]||"Workspace"}</b></span><div className="topbar-actions"><Link className="public-site-link" to="/">View public website ↗</Link><small className="connection-status"><i/> Firebase connected</small><ThemeToggle/></div></header><div className="page">{children}</div></main>
 </div>;
}
function Heading({title,sub,action}){return <div className="heading"><div><small>GLORY WORKSPACE</small><h1>{title}</h1><p>{sub}</p></div>{action}</div>;}
function Empty({title,text}){return <div className="empty"><b>♫</b><h3>{title}</h3><p>{text}</p></div>;}
function Dashboard(){
 const {role}=useAuth();
 const {value:s,error:songError,loaded:songsLoaded}=useData("songs");
 const {value:r,error:reportError,loaded:reportsLoaded}=useData("reports");
 const {value:roles,error:roleError,loaded:rolesLoaded}=useData("roles",role==="SUPER_ADMIN");
 if(!songsLoaded||!reportsLoaded||(role==="SUPER_ADMIN"&&!rolesLoaded))return <div className="boot"><LoadingIndicator label="Loading dashboard data…" /></div>;
 const error=songError||reportError||(role==="SUPER_ADMIN"?roleError:"");
 if(error)return <><Heading title="Overview" sub="A clear view of the Glory library and the work that needs your attention."/><div className="error-box" role="alert">Dashboard data could not be loaded: {error}. Check your Firebase connection and database read permissions, then refresh.</div></>;
 const songs=Object.entries(s||{}).map(([id,v])=>norm(id,v));
 const reports=Object.values(r||{});
 const pending=reports.filter(x=>!["RESOLVED","REJECTED"].includes(x.status||"OPEN")).length;
 const pub=songs.filter(x=>x.status==="PUBLISHED").length;
 const man=Object.values(roles||{}).filter(x=>["ADMIN","CONTENT_MANAGER"].includes(typeof x==="string"?x:x?.role)).length;
 const recent=[...songs].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).slice(0,10);
 return <><Heading title="Good work starts here." sub="A clear view of the Glory library and the work that needs your attention." action={<Link className="primary-btn" to="/admin/songs/new">＋ New song</Link>}/><div className="stats">{[["Total songs",songs.length,"♫"],["Published",pub,"✓"],["Open reports",pending,"◎"],["Content managers",man,"♙"]].map(x=><div className="stat" key={x[0]}><i>{x[2]}</i><small>{x[0]}</small><strong>{x[1]}</strong></div>)}</div><div className="cols"><section className="panel"><div className="panel-title"><h3>Recently updated</h3><Link to="/admin/songs">View library ↗</Link></div>{recent.length?recent.map(x=><Link className="recent" key={x.firebaseKey} to={"/admin/songs/"+x.firebaseKey+"/edit"}><b>♫</b><span><strong>{x.songTitle}</strong><small>{x.songLanguage} · {x.songCategory}</small></span><em className={"pill "+String(x.status||"draft").toLowerCase()}>{x.status||"DRAFT"}</em></Link>):<Empty title="Your library is ready" text="Create your first song or connect existing songs in Firebase."/>}</section><section className="panel"><div className="panel-title"><h3>Content health</h3></div><div className="health"><strong>{songs.filter(x=>x.status==="DRAFT"||x.status==="REVIEW").length}</strong><span>Drafts & in review</span></div><div className="health"><strong>{pending}</strong><span>Reports awaiting review</span></div><Link className="text-link" to="/admin/reports">Open correction queue →</Link></section></div><div className="quick"><Link to="/admin/songs/new">＋　Add a song</Link><Link to="/admin/reports">◎　Review corrections</Link><Link to="/admin/announcements">◈　Publish an update</Link></div></>;
}
function Songs(){
 const {value:songsData,error}=useData("songs"),{value:config}=useData("appConfig"),{role}=useAuth(),location=useLocation(),[searchParams,setSearchParams]=useSearchParams();
 const q=searchParams.get("q")||"",status=["ALL","DRAFT","REVIEW","PUBLISHED","ARCHIVED"].includes(searchParams.get("status"))?searchParams.get("status"):"ALL",lang=searchParams.get("lang")||"ALL",category=searchParams.get("category")||"ALL",key=searchParams.get("key")||"ALL";
 const sort=["title","number","language","updated"].includes(searchParams.get("sort"))?searchParams.get("sort"):"title",requestedPage=Number(searchParams.get("page")||1),page=Number.isInteger(requestedPage)&&requestedPage>0?requestedPage:1,requestedPageSize=Number(searchParams.get("pageSize")),pageSize=[25,50,100].includes(requestedPageSize)?requestedPageSize:50;
 const [selected,Select]=useState([]);
 const [openActionId,setOpenActionId]=useState(null),[actionMenuPosition,setActionMenuPosition]=useState({top:0,left:0});
 const [busy,B]=useState(false),[progress,Progress]=useState("");
 const returnTo=location.pathname+location.search;
 const updateLibraryParams=useCallback((changes,{resetPage=false}={})=>setSearchParams(current=>{
  const next=new URLSearchParams(current);
  Object.entries(changes).forEach(([name,value])=>{
   if(value==null||value===""||value==="ALL"||(name==="sort"&&value==="title")||(name==="pageSize"&&Number(value)===50)||(name==="page"&&Number(value)===1))next.delete(name);
   else next.set(name,String(value));
  });
  if(resetPage)next.delete("page");
  return next;
 },{replace:true}),[setSearchParams]);
 const all=Object.entries(songsData||{}).map(([id,v])=>norm(id,v));
 const langs=mergeTaxonomyOptions(DEFAULT_LANGUAGES,config?.languages,all.map(x=>x.songLanguage));
 const categories=mergeTaxonomyOptions(DEFAULT_CATEGORIES,config?.categories,all.map(x=>x.songCategory));
 const keys=[...new Set(all.map(x=>x.originalKey).filter(Boolean))].sort();
 const term=q.trim().toLocaleLowerCase();
 const rows=all.filter(x=>
  (status==="ALL"||x.status===status)&&
  (lang==="ALL"||taxonomyKey(x.songLanguage)===taxonomyKey(lang))&&
  (category==="ALL"||taxonomyKey(x.songCategory)===taxonomyKey(category))&&
  (key==="ALL"||x.originalKey===key)&&
  (!term||[x.songTitle,x.songNo,x.artist,x.songLanguage,x.songCategory,x.originalKey].join(" ").toLocaleLowerCase().includes(term))
 ).sort((a,b)=>{
  if(sort==="number")return Number(a.songNo||0)-Number(b.songNo||0)||String(a.songTitle).localeCompare(String(b.songTitle));
  if(sort==="updated")return Number(b.updatedAt||0)-Number(a.updatedAt||0);
  if(sort==="language")return String(a.songLanguage||"").localeCompare(String(b.songLanguage||""))||String(a.songTitle).localeCompare(String(b.songTitle));
  return String(a.songTitle||"").localeCompare(String(b.songTitle||""),undefined,{sensitivity:"base"});
 });
 const pageCount=Math.max(1,Math.ceil(rows.length/pageSize));
 const visible=rows.slice((page-1)*pageSize,page*pageSize);
 const selectedVisible=visible.length>0&&visible.every(x=>selected.includes(x.firebaseKey));
 useEffect(()=>{Select([]);},[q,status,lang,category,key,sort,pageSize]);
 useEffect(()=>{
  const closeOnOutside=e=>{if(!e.target.closest(".song-row-actions")&&!e.target.closest(".song-action-menu"))setOpenActionId(null);};
  const closeOnEscape=e=>{if(e.key==="Escape")setOpenActionId(null);};
  document.addEventListener("pointerdown",closeOnOutside);
  document.addEventListener("keydown",closeOnEscape);
  return ()=>{document.removeEventListener("pointerdown",closeOnOutside);document.removeEventListener("keydown",closeOnEscape);};
 },[]);
 useEffect(()=>{if(songsData&&page>pageCount)updateLibraryParams({page:pageCount});},[songsData,page,pageCount,updateLibraryParams]);
 const toggleOne=(id,checked)=>Select(old=>checked?[...new Set([...old,id])]:old.filter(x=>x!==id));
 const togglePage=checked=>Select(old=>checked?[...new Set([...old,...visible.map(x=>x.firebaseKey)])]:old.filter(id=>!visible.some(x=>x.firebaseKey===id)));
 const archiveSong=async song=>{
  const snap=await get(ref(database,"songs/"+song.firebaseKey));
  if(!snap.exists())throw new Error("Song no longer exists: "+song.songTitle);
  const existing=norm(song.firebaseKey,snap.val());
  await saveSongToFirebase({database,songId:song.firebaseKey,existing,edited:{...existing,status:"ARCHIVED",visibility:"PRIVATE"},uid:auth.currentUser.uid,changeNote:"Archived from Song Library"});
 };
 const archiveSelected=async()=>{
  if(!selected.length||busy)return;
  const targets=all.filter(x=>selected.includes(x.firebaseKey));
  if(!window.confirm("Archive "+targets.length+" selected song(s)? This changes status and visibility; it does not delete song data."))return;
  B(true);Progress("Preparing bulk archive…");let done=0,failed=[];
  try{
   for(const song of targets){
    Progress("Archiving "+(done+1)+" of "+targets.length+": "+song.songTitle);
    try{await archiveSong(song);done++;}catch(e){failed.push(song.songTitle+": "+e.message);}
   }
   Select([]);
   if(failed.length)alert(done+" song(s) archived. "+failed.length+" failed:\n"+failed.slice(0,8).join("\n"));
   else alert(done+" song(s) archived successfully.");
  }finally{B(false);Progress("");}
 };
 const singleArchive=async song=>{
  if(!window.confirm("Archive "+song.songTitle+"? The song will remain in Firebase and can be edited later."))return;
  B(true);try{await archiveSong(song);}catch(e){alert(e.message);}finally{B(false);}
 };
 const from=(page-1)*pageSize+1,to=Math.min(page*pageSize,rows.length);
 return <>
  <Heading title="Song library" sub="Search, organize and manage your worship catalogue." action={can(role,"create")&&<Link className="primary-btn" to="/admin/songs/new">＋ Add song</Link>}/>
  <section className="panel table-panel song-library-panel">
   <div className="song-library-toolbar">
    <label className="song-library-search"><span>⌕</span><input aria-label="Search songs" placeholder="Search title, song number, artist, language…" value={q} onChange={e=>updateLibraryParams({q:e.target.value},{resetPage:true})}/>{q&&<button type="button" onClick={()=>updateLibraryParams({q:""},{resetPage:true})} aria-label="Clear search">×</button>}</label>
    <div className="song-library-filters">
     <select aria-label="Filter by status" value={status} onChange={e=>updateLibraryParams({status:e.target.value},{resetPage:true})}><option value="ALL">All statuses</option>{["DRAFT","REVIEW","PUBLISHED","ARCHIVED"].map(x=><option key={x} value={x}>{x}</option>)}</select>
     <select aria-label="Filter by language" value={lang} onChange={e=>updateLibraryParams({lang:e.target.value},{resetPage:true})}><option value="ALL">All languages</option>{langs.map(x=><option key={x}>{x}</option>)}</select>
     <select aria-label="Filter by category" value={category} onChange={e=>updateLibraryParams({category:e.target.value},{resetPage:true})}><option value="ALL">All categories</option>{categories.map(x=><option key={x}>{x}</option>)}</select>
     <select aria-label="Filter by key" value={key} onChange={e=>updateLibraryParams({key:e.target.value},{resetPage:true})}><option value="ALL">All keys</option>{keys.map(x=><option key={x}>{x}</option>)}</select>
    </div>
    <div className="song-library-toolbar-bottom">
     <label className="song-library-sort">Sort by <select value={sort} onChange={e=>updateLibraryParams({sort:e.target.value},{resetPage:true})}><option value="title">Title A–Z</option><option value="number">Song number</option><option value="language">Language</option><option value="updated">Recently updated</option></select></label>
     <button type="button" className="secondary-btn" onClick={()=>{setSearchParams({}, {replace:true});Select([]);}}>Reset filters</button>
     <span className="song-library-count">{rows.length.toLocaleString()} matching songs · {all.length.toLocaleString()} total</span>
    </div>
   </div>}
   {error&&<p className="error-box">{error}</p>}
   {!songsData&& !error&&<div className="song-index-empty"><LoadingIndicator label="Loading song library…" className="glory-loading--compact" /></div>}
   {songsData&&Object.keys(songsData).length===0&&<Empty title="No songs found" text="Your existing /songs collection is empty."/>}
   {songsData&&Object.keys(songsData).length>0&&<>
    {can(role,"archive")&&selected.length>0&&<div className="song-bulk-bar"><span>{selected.length} selected</span><button className="secondary-btn" onClick={()=>Select([])} disabled={busy}>Clear selection</button><button className="danger-btn" onClick={archiveSelected} disabled={busy}>{busy?"Working…":"Archive selected"}</button></div>}
    {progress&&<div className="song-bulk-progress">{progress}</div>}
    <div className="scroll song-library-table-wrap"><table className="song-library-table"><thead><tr>{can(role,"archive")&&<th className="song-select-cell"><input type="checkbox" aria-label="Select all songs on this page" checked={selectedVisible} onChange={e=>togglePage(e.target.checked)}/></th>}<th>SONG</th><th>LANGUAGE</th><th>CATEGORY</th><th>KEY</th><th>STATUS</th><th>UPDATED</th><th>ACTIONS</th></tr></thead><tbody>
     {visible.map(x=><tr key={x.firebaseKey}>{can(role,"archive")&&<td className="song-select-cell"><input type="checkbox" aria-label={"Select "+x.songTitle} checked={selected.includes(x.firebaseKey)} onChange={e=>toggleOne(x.firebaseKey,e.target.checked)}/></td>}<td className="song-title-cell"><span className="cms-song-identity"><img className="cms-song-thumbnail" src={getSongListCover(x)} alt="" loading="lazy" onError={handleSongThumbnailError}/><span className="cms-song-copy"><b>{x.songTitle}</b><small>#{x.songNo||"—"}{x.artist?" · "+x.artist:""}</small></span></span></td><td>{x.songLanguage}</td><td>{x.songCategory}</td><td>{x.originalKey}</td><td><em className={"pill "+String(x.status||"DRAFT").toLowerCase()}>{x.status||"DRAFT"}</em></td><td>{x.updatedAt?new Date(x.updatedAt).toLocaleDateString():"—"}</td><td><div className="song-row-actions"><button type="button" className="song-row-action-trigger" aria-label={"More actions for "+x.songTitle} aria-expanded={openActionId===x.firebaseKey} onClick={e=>{const rect=e.currentTarget.getBoundingClientRect();const menuHeight=can(role,"archive")?126:92;const top=rect.bottom+menuHeight+8>window.innerHeight?Math.max(8,rect.top-menuHeight-8):rect.bottom+6;const left=Math.max(8,Math.min(window.innerWidth-164,rect.right-154));setActionMenuPosition({top,left});setOpenActionId(current=>current===x.firebaseKey?null:x.firebaseKey);}}>•••</button>{openActionId===x.firebaseKey&&createPortal(<div className="song-action-menu" style={actionMenuPosition}><Link to={"/admin/songs/"+x.firebaseKey+"/edit"} state={{returnTo}} onClick={()=>setOpenActionId(null)}>Edit song</Link><Link to={"/admin/songs/"+x.firebaseKey+"/history"} onClick={()=>setOpenActionId(null)}>Version history</Link>{can(role,"archive")&&<button onClick={()=>{setOpenActionId(null);singleArchive(x);}} disabled={busy}>Archive</button>}</div>,document.querySelector(".shell")||document.body)}</div></td></tr>)}
    </tbody></table></div>
    {!visible.length&&<Empty title="No matching songs" text="Change your search or filters."/>}
    <div className="song-library-pagination"><span>Showing {rows.length?from:0}–{to} of {rows.length.toLocaleString()} matching songs</span><div className="song-pagination-controls"><label>Rows <select value={pageSize} onChange={e=>updateLibraryParams({pageSize:Number(e.target.value)},{resetPage:true})}><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label><button className="secondary-btn" disabled={page<=1} onClick={()=>updateLibraryParams({page:page-1})}>Previous</button><span>Page {page} of {pageCount}</span><button className="secondary-btn" disabled={page>=pageCount} onClick={()=>updateLibraryParams({page:page+1})}>Next</button></div></div>
   </>}
  </section>
 </>;
}
function SongEditor({create=false}){const {id}=useParams(),nav=useNavigate(),location=useLocation(),{user,role}=useAuth(),{value:remote}=useData("songs/"+(id||"none"),!!id),{value:config}=useData("appConfig"),{value:allSongData}=useData("songs"),[f,F]=useState(null),[sections,T]=useState([]),[note,N]=useState(""),[error,E]=useState(""),[busy,B]=useState(false),[pendingSave,PS]=useState(null),[activeTab,AT]=useState("info"),[nextSongNo,NSN]=useState(null),[numberLoading,NL]=useState(false),[selectedDuplicateId,setSelectedDuplicateId]=useState(null),returnTo=location.state?.returnTo||"/admin/songs";useEffect(()=>{if(remote&&id){const x=norm(id,remote);F(x);T(x.sections||[]);}},[remote,id]);useEffect(()=>{if(!create)return;F({songNo:"",songTitle:"",songLanguage:"English",songCategory:"Worship",originalKey:"C",tempo:"",artist:"",author:"",composer:"",description:"",youtubeUrl:"",status:"DRAFT",visibility:"PRIVATE",version:0});let active=true;NL(true);allocateNextSongNo(database).then(number=>{if(active)NSN(number);}).catch(err=>{if(active)E("Could not determine the next song number: "+err.message);}).finally(()=>{if(active)NL(false);});return()=>{active=false;};},[create]);if(!f)return <div className="boot"><LoadingIndicator label="Loading song…" /></div>;const field=(k,v)=>F({...f,[k]:v});const editorSongs=Object.entries(allSongData||{}).map(([songId,song])=>norm(songId,song));const duplicateMatches=create?checkDuplicateSongs({songTitle:f.songTitle,sections},editorSongs):[];const languageOptions=mergeTaxonomyOptions(DEFAULT_LANGUAGES,[...arr(config?.languages),...editorSongs.map(x=>x.songLanguage),f.songLanguage]);const categoryOptions=mergeTaxonomyOptions(DEFAULT_CATEGORIES,[...arr(config?.categories),...editorSongs.map(x=>x.songCategory),f.songCategory]);const save=async publish=>{
 if(!f.songTitle?.trim()){E("Song title is required.");return;}
 if(String(f.youtubeUrl||"").trim()&&!getYouTubeVideoId(f.youtubeUrl)){E("Enter a valid YouTube video URL (youtube.com or youtu.be).");AT("info");return;}
 if(create&&(!Number.isInteger(nextSongNo)||nextSongNo<1)){E("A unique song number has not been reserved yet. Wait for the number to load and try again.");return;}
 const edited={...f,songNo:create?nextSongNo:Number(remote?.songNo??f.songNo??0),sections:sections,status:publish?"PUBLISHED":f.status,visibility:publish?"PUBLIC":f.visibility};
 if(pendingSave&&JSON.stringify(edited)!==JSON.stringify(pendingSave.edited)){E("A previous save is unfinished. Retry that save without changing the song, then make your next edits.");return;}
 B(true);E("");
 try{
  let operation=pendingSave;
  if(!operation){
   const songId=create?push(ref(database,"songs")).key:id;
   if(!songId)throw new Error("Could not allocate a song ID.");
   const operationId=typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():"op-"+Date.now()+"-"+Math.random().toString(16).slice(2);
   operation={songId,operationId,preparedAt:stamp(),edited,existing:create?null:f,changeNote:note};
   PS(operation);
  }
  const result=await saveSongToFirebase({database,songId:operation.songId,existing:operation.existing,edited:operation.edited,uid:user.uid,changeNote:operation.changeNote,operationId:operation.operationId,preparedAt:operation.preparedAt});
  PS(null);F(norm(result.songId,result.song));T(result.song.sections||[]);
  if(create)nav("/admin/songs/"+result.songId+"/edit");
 }catch(e){E(e.message);}finally{B(false);}
};return <><Heading title={create?"Create a song":"Edit song"} sub="Complete each step in its own tab. Changes stay available as you move between tabs." action={<Link className="secondary-btn" to={returnTo}>← Library</Link>}/>
<div className="song-editor-tabs" role="tablist" aria-label="Song editor steps">
<button type="button" role="tab" aria-selected={activeTab==="info"} className={activeTab==="info"?"active":""} onClick={()=>AT("info")}><span>01</span>Song information</button>
<button type="button" role="tab" aria-selected={activeTab==="lyrics"} className={activeTab==="lyrics"?"active":""} onClick={()=>AT("lyrics")}><span>02</span>Lyrics sections</button>
<button type="button" role="tab" aria-selected={activeTab==="chords"} className={activeTab==="chords"?"active":""} onClick={()=>AT("chords")}><span>03</span>Chord adding</button>
</div>
<div className="editor-grid song-editor-tab-content"><div>
{activeTab==="info"&&<section className="panel editor"><h3>01　Song information</h3><div className="form-grid">{[["songTitle","Song title"],["songNo","Song number"],["songLanguage","Language"],["songCategory","Category"],["originalKey","Original key"],["tempo","Tempo (BPM)"],["artist","Artist"],["author","Lyric writer"],["composer","Composer"],["copyright","Copyright"],["year","Year"],["coverImageUrl","Cover image URL"]].map(([k,l])=><label key={k}>{l}{k==="songNo"?<input value={create?(numberLoading?"Loading…":nextSongNo??"Unavailable"):String(remote?.songNo??f.songNo??"")} readOnly aria-readonly="true" title={create?"Automatically assigned from the highest Firebase song number":"Existing song number cannot be changed"}/>:k==="songLanguage"?<select value={f[k]||"English"} onChange={e=>field(k,e.target.value)}>{languageOptions.map(option=><option key={taxonomyKey(option)} value={option}>{option}</option>)}</select>:k==="songCategory"?<select value={f[k]||"Worship"} onChange={e=>field(k,e.target.value)}>{categoryOptions.map(option=><option key={taxonomyKey(option)} value={option}>{option}</option>)}</select>:<input value={f[k]||""} onChange={e=>field(k,e.target.value)}/>}</label>)}<label className="wide">YouTube video URL<input type="url" inputMode="url" placeholder="https://www.youtube.com/watch?v=…" value={f.youtubeUrl||""} onChange={e=>field("youtubeUrl",e.target.value)}/><small className="hint">Optional. Supports YouTube watch, youtu.be, Shorts and embed links.</small></label>{getYouTubeVideoId(f.youtubeUrl)&&<div className="wide cms-youtube-preview"><div className="cms-youtube-frame"><iframe src={`https://www.youtube-nocookie.com/embed/${getYouTubeVideoId(f.youtubeUrl)}`} title="YouTube video preview" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen/></div><small className="hint">Video preview</small></div>}<label className="wide">Description<textarea rows="2" value={f.description||""} onChange={e=>field("description",e.target.value)}/></label>{create&&String(f.songTitle||"").trim()&&<div className="wide duplicate-song-check" role="status"><div className="duplicate-song-check-heading"><b>Check existing songs</b><span>{duplicateMatches.length?`${duplicateMatches.length} possible match${duplicateMatches.length===1?"":"es"}`:"No similar songs found"}</span></div>{duplicateMatches.length>0&&<div className="duplicate-song-match-list">{duplicateMatches.slice(0,6).map((match,index)=>{const song=match.matchedSong;return <div className="duplicate-song-match" key={song.firebaseKey||index}><div className="duplicate-song-match-copy"><b>{song.songTitle}</b><small>#{song.songNo||"—"} · {song.songLanguage||"Language not set"} · {song.songCategory||"Uncategorized"}</small></div><span className={`duplicate-match-level ${String(match.type).toLowerCase()}`}>{match.type==="EXACT"?"Exact match":match.type==="HIGH"?"Very similar":"Possible match"}</span><button type="button" className="duplicate-song-open" aria-expanded={selectedDuplicateId===song.firebaseKey} onClick={()=>setSelectedDuplicateId(current=>current===song.firebaseKey?null:song.firebaseKey)}>{selectedDuplicateId===song.firebaseKey?"Hide preview":"Preview song"} <span aria-hidden="true">{selectedDuplicateId===song.firebaseKey?"⌃":"⌄"}</span></button>{selectedDuplicateId===song.firebaseKey&&<div className="duplicate-song-preview"><div className="duplicate-song-preview-heading"><b>{song.songTitle}</b><span>#{song.songNo||"—"} · {song.songLanguage||"Language not set"} · {song.songCategory||"Uncategorized"}</span></div>{song.sections?.length?<div className="duplicate-song-preview-lyrics">{song.sections.map((section,sectionIndex)=><section key={section.sectionNo||sectionIndex}><b>{section.title||"Lyrics"}</b>{(section.lines||[]).map((line,lineIndex)=><p key={lineIndex}>{line.text||""}</p>)}</section>)}</div>:<p className="hint">No lyrics are available for this song.</p>}</div>}</div>;})}</div>}{duplicateMatches.length>6&&<small className="hint">Showing the 6 closest matches.</small>}<small className="hint">Review these songs before saving to avoid adding the same song twice. This is a warning, not a save blocker.</small></div>}<label className="wide">Tags (comma separated)<input value={arr(f.tags).join(", ")} onChange={e=>field("tags",e.target.value.split(",").map(v=>v.trim()).filter(Boolean))}/></label><label className="wide">Aliases (comma separated)<input value={arr(f.aliases).join(", ")} onChange={e=>field("aliases",e.target.value.split(",").map(v=>v.trim()).filter(Boolean))}/></label><label className="wide">Preferred keys (comma separated)<input value={arr(f.preferredKeys).join(", ")} onChange={e=>field("preferredKeys",e.target.value.split(",").map(v=>v.trim()).filter(Boolean))}/></label></div></section>}
{(activeTab==="lyrics"||activeTab==="chords")&&<section className="panel editor"><h3>{activeTab==="lyrics"?"02　Lyrics sections":"03　Chord adding"}</h3><p className="hint">{activeTab==="lyrics"?"Add and organize verses, choruses and lyric lines here.":"Select a chord, then click its position in the lyrics below. Your lyrics remain editable in tab 02."}</p><SongEditorWorkspace value={sections} onChange={T} activeTab={activeTab}/></section>}
</div>
<aside><section className="panel publish"><small>PUBLISHING</small><h3>Ready to share?</h3><label>Status<select value={f.status} onChange={e=>field("status",e.target.value)}>{["DRAFT","REVIEW","PUBLISHED","ARCHIVED"].map(x=><option>{x}</option>)}</select></label><label>Visibility<select value={f.visibility} onChange={e=>field("visibility",e.target.value)}><option>PRIVATE</option><option>PUBLIC</option></select></label><label>Change note<input value={note} onChange={e=>N(e.target.value)} placeholder="What changed?"/></label>{error&&<p className="error-box">{error}</p>}<button className="primary-btn full" disabled={busy||!can(role,create?"create":"edit")||(create&&(numberLoading||nextSongNo==null))} onClick={()=>save(false)}>{busy?"Saving…":"Save draft / changes"}</button>{can(role,"publish")&&<button className="publish-btn full" disabled={busy||(create&&(numberLoading||nextSongNo==null))} onClick={()=>save(true)}>✓ Save & publish</button>}<small className="hint">Publishing requires matching RTDB security rules.</small></section><section className="panel preview"><small>LIVE PREVIEW</small><h3>{f.songTitle||"Song title"}</h3><p>{f.songLanguage} · {f.originalKey} {f.tempo? "· "+f.tempo+" BPM":""}</p>{sections.map((s,i)=><section key={i}><b>{s.title}</b>{s.lines.map((l,j)=><p key={j}>{l.text}</p>)}</section>)}</section></aside></div></>;}
function History(){const {id}=useParams(),{value:song}=useData("songs/"+id),{value:v}=useData("songVersions/"+id),items=Object.entries(v||{}).map(([k,x])=>({...x,key:k})).sort((a,b)=>(b.changedAt||0)-(a.changedAt||0));return <><Heading title="Version history" sub={song?.songTitle||"Song revision log"} action={<Link className="secondary-btn" to={"/admin/songs/"+id+"/edit"}>← Editor</Link>}/><section className="panel history">{items.length?items.map(x=><div key={x.key}><b>Version {x.version||x.key}</b><p>{x.changeNote||"Song updated"}</p><small>{x.changedAt?new Date(x.changedAt).toLocaleString():""} · {x.changedBy||"Editor"}</small></div>):<Empty title="No history yet" text="Snapshots appear after songs are saved in the CMS."/>}</section></>;}
function Reports(){const {value}=useData("reports"),{can:allowed}=useAuth(),[filter,F]=useState("OPEN"),[selected,S]=useState(null),items=Object.entries(value||{}).map(([id,x])=>({...x,id})).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)),rows=items.filter(x=>filter==="ALL"||(x.status||"OPEN")===filter);const status=async (x,s)=>update(ref(database,"reports/"+x.id),{status:s,reviewedBy:auth.currentUser.uid,updatedAt:stamp(),...(s==="RESOLVED"?{resolvedBy:auth.currentUser.uid,resolvedAt:stamp()}:{})});return <><Heading title="Correction queue" sub="Review lyric, chord and metadata issues reported by listeners."/><div className="tabs">{["OPEN","INVESTIGATING","RESOLVED","REJECTED","ALL"].map(x=><button className={filter===x?"active":""} onClick={()=>F(x)}>{x}</button>)}</div><div className="report-grid"><section className="panel report-list">{rows.map(x=><button className={selected?.id===x.id?"selected":""} onClick={()=>S(x)} key={x.id}><small>{x.type||"SONG REPORT"} · {x.status||"OPEN"}</small><b>{x.songTitle||x.songName||"Song correction"}</b><p>{x.message||x.description||"No details"}</p></button>)}{!rows.length&&<Empty title="Queue is clear" text="No reports in this view."/>}</section><section className="panel report-detail">{selected?<><small>REPORT DETAILS</small><h2>{selected.songTitle||selected.songName||"Song correction"}</h2><p>{selected.message||selected.description}</p><dl><dt>Song ID</dt><dd>{selected.songId||"—"}</dd><dt>Submitted by</dt><dd>{selected.userId||"—"}</dd><dt>Report ID</dt><dd>{selected.id}</dd></dl>{allowed("resolve")&&<div className="actions"><button className="secondary-btn" onClick={()=>status(selected,"INVESTIGATING")}>Investigating</button><button className="primary-btn" onClick={()=>status(selected,"RESOLVED")}>Resolve</button><button className="danger-btn" onClick={()=>status(selected,"REJECTED")}>Reject</button></div>}{selected.songId&&<Link to={"/admin/songs/"+selected.songId+"/edit"}>Open related song ↗</Link>}</>:<Empty title="Select a report" text="Choose a report to inspect and update its status."/>}</section></div></>;}
function Taxonomy(){const {value:c}=useData("appConfig"),{value:songs}=useData("songs"),[cat,C]=useState(""),[lang,L]=useState(""),[notice,N]=useState(""),[error,E]=useState("");const songValues=Object.values(songs||{}).map(x=>norm(x.firebaseKey,x));const defaults={categories:DEFAULT_CATEGORIES,languages:DEFAULT_LANGUAGES};const songTaxonomy={categories:songValues.map(x=>x.songCategory),languages:songValues.map(x=>x.songLanguage)};const options={categories:mergeTaxonomyOptions(DEFAULT_CATEGORIES,c?.categories,songValues.map(x=>x.songCategory)),languages:mergeTaxonomyOptions(DEFAULT_LANGUAGES,c?.languages,songValues.map(x=>x.songLanguage))};const add=async(k,v,clear)=>{const value=taxonomyNormalize(v);if(!value)return;const current=uniqueTaxonomyValues([...(defaults[k]||[]),...arr(c?.[k]),...(songTaxonomy[k]||[])]);if(current.some(item=>taxonomyKey(item)===taxonomyKey(value))){N((k==="categories"?"Category":"Language")+" already exists.");return;}try{await set(ref(database,"appConfig/"+k),uniqueTaxonomyValues([...current,value]));clear("");N(value+" added successfully.");E("");}catch(err){E("Could not save "+value+": "+err.message);}};const remove=async(k,value)=>{const isDefault=(defaults[k]||[]).some(x=>taxonomyKey(x)===taxonomyKey(value));const usage=songValues.filter(song=>taxonomyKey(k==="categories"?song.songCategory:song.songLanguage)===taxonomyKey(value)).length;if(isDefault||usage>0){N(isDefault?value+" is a built-in option and cannot be removed.":value+" is used by "+usage+" existing song(s); it cannot be removed without changing those songs.");E("");return;}if(!window.confirm("Remove "+value+" from "+(k==="categories"?"categories":"languages")+"? This only removes the taxonomy option and does not modify songs."))return;try{const current=uniqueTaxonomyValues(c?.[k]);const next=current.filter(x=>taxonomyKey(x)!==taxonomyKey(value));await set(ref(database,"appConfig/"+k),next);N(value+" removed successfully.");E("");}catch(err){E("Could not remove "+value+": "+err.message);}};const usageCount=(k,value)=>songValues.filter(song=>taxonomyKey(k==="categories"?song.songCategory:song.songLanguage)===taxonomyKey(value)).length;return <><Heading title="Categories & languages" sub="Manage the taxonomy used by the Glory catalogue."/><div className="taxonomy-layout">{[["Categories","categories",cat,C],["Languages","languages",lang,L]].map(([title,key,val,setter])=><section className="panel taxonomy taxonomy-panel" key={key}><div className="taxonomy-heading"><div><h3>{title}</h3><p>{options[key].length} options</p></div></div><div className="taxonomy-list">{options[key].map(x=>{const isDefault=(defaults[key]||[]).some(d=>taxonomyKey(d)===taxonomyKey(x));const used=usageCount(key,x);const removable=!isDefault&&used===0;const status=isDefault?"Default":used>0?"In use · "+used:"Custom";return <div className="taxonomy-row" key={taxonomyKey(x)}><div className="taxonomy-value"><span className="taxonomy-name">{x}</span><span className={"taxonomy-status "+(isDefault?"is-default":used>0?"is-used":"is-custom")}>{status}</span></div>{removable?<button type="button" className="taxonomy-remove" title="Remove unused custom option" onClick={()=>remove(key,x)}>Remove</button>:<span className="taxonomy-protected" title={isDefault?"Built-in option is protected":"Used by existing songs; protected"}>Protected</span>}</div>;})}</div><form className="taxonomy-add-form" onSubmit={e=>{e.preventDefault();add(key,val,setter);}}><input value={val} onChange={e=>setter(e.target.value)} placeholder={"Add "+title.toLowerCase().slice(0,-1)} aria-label={"Add "+title.toLowerCase().slice(0,-1)}/><button className="primary-btn">＋ Add</button></form></section>)}</div>{notice&&<p className="notice">{notice}</p>}{error&&<p className="error-box">{error}</p>}<p className="notice">Built-in options and values used by existing songs are protected. Removing an unused custom option only updates appConfig and never changes song records.</p></>;}
function Users(){
 const {value:u,error:userError}=useData("users"),{value:r,error:roleError}=useData("roles"),{user}=useAuth();
 const [roleFilter,setRoleFilter]=useState("ALL"),[peopleSearch,setPeopleSearch]=useState("");
 const ids=new Set([...Object.keys(u||{}),...Object.keys(r||{})]);
 const rows=[...ids].map(uid=>{
  const profile=u?.[uid]||{},rawRole=r?.[uid],assignedRole=(typeof rawRole==="string"?rawRole:rawRole?.role)||"USER";
  return {uid,...profile,role:String(assignedRole).toUpperCase()};
 }).sort((a,b)=>(a.displayName||a.email||a.uid).localeCompare(b.displayName||b.email||b.uid));
 const roleOptions=["ALL","SUPER_ADMIN","ADMIN","CONTENT_MANAGER","USER"];
 const roleCounts=roleOptions.reduce((counts,role)=>{counts[role]=role==="ALL"?rows.length:rows.filter(x=>x.role===role).length;return counts;},{});
 const term=peopleSearch.trim().toLocaleLowerCase();
 const filteredRows=rows.filter(x=>(roleFilter==="ALL"||x.role===roleFilter)&&(!term||[x.displayName,x.email,x.uid].filter(Boolean).join(" ").toLocaleLowerCase().includes(term)));
 const loading=u===null||r===null;
 const change=async(x,v)=>{
  if(x.uid===user.uid||x.role==="SUPER_ADMIN")return;
  try{await update(ref(database,"roles/"+x.uid),{role:v,updatedAt:stamp(),updatedBy:user.uid});}
  catch(e){alert("Could not update role. Check Firebase rules: "+e.message);}
 };
 return <>
  <Heading title="People & roles" sub="Only the platform owner can assign administrator and contributor access." action={<span className="pill">{rows.length} {rows.length===1?"person":"people"}</span>}/>
  <div className="notice">SUPER_ADMIN is the protected platform-owner role. You can assign ADMIN, CONTENT_MANAGER or USER to other accounts. Existing Android user profiles and favorites remain under the same Firebase paths.</div>
  {(userError||roleError)&&<p className="error-box" role="alert">Could not load account records: {userError||roleError}</p>}
  {!userError&&!roleError&&loading&&<div className="panel people-loading"><LoadingIndicator label="Loading people and roles…" className="glory-loading--compact" /></div>}
  {!userError&&!roleError&&!loading&&<section className="panel table-panel people-panel" style={{marginTop:14}}>
   <div className="panel-title people-heading"><div><h3>People</h3><small>{filteredRows.length} of {rows.length} registered accounts</small></div>
    <label className="people-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search people" placeholder="Search name, email or user ID" value={peopleSearch} onChange={e=>setPeopleSearch(e.target.value)}/>{peopleSearch&&<button type="button" onClick={()=>setPeopleSearch("")} aria-label="Clear search">×</button>}</label>
   </div>
   <div className="people-role-filters" role="group" aria-label="Filter people by role">
    {roleOptions.map(role=><button type="button" key={role} className={roleFilter===role?"active":""} aria-pressed={roleFilter===role} onClick={()=>setRoleFilter(role)}><span>{role==="ALL"?"All roles":labels[role]}</span><b>{roleCounts[role]}</b></button>)}
   </div>
   <div className="scroll"><table><thead><tr><th>PERSON</th><th>EMAIL</th><th>ROLE</th><th>USER ID</th></tr></thead><tbody>
    {filteredRows.map(x=><tr key={x.uid}><td><b>{x.displayName||"Glory member"}</b></td><td>{x.email||"—"}</td>
     <td>{x.role==="SUPER_ADMIN"||x.uid===user.uid?<span className="pill">{labels[x.role]||x.role}{x.uid===user.uid?" · You":""}</span>:<select aria-label={"Role for "+(x.displayName||x.email||x.uid)} value={x.role} onChange={e=>change(x,e.target.value)}>{["USER","CONTENT_MANAGER","ADMIN"].map(v=><option key={v} value={v}>{labels[v]||v}</option>)}</select>}</td>
     <td title={x.uid}>{x.uid.slice(0,12)}…</td></tr>)}
   </tbody></table></div>
   {!filteredRows.length&&<Empty title={rows.length?"No matching people":"No contributors yet"} text={rows.length?"Try another role filter or search term.":"Accounts appear after they sign in and their profiles are saved in Firebase. Check the SUPER_ADMIN role and database read rules if this list is unexpectedly empty."}/>}
  </section>}
 </>;
}
function Announcements(){const [title,T]=useState(""),[body,B]=useState(""),[kind,K]=useState("ANNOUNCEMENT"),[error,E]=useState("");const {value}=useData("announcements");const publish=async e=>{e.preventDefault();E("");try{const r=push(ref(database,"announcements"));await set(r,{title,body,type:kind,status:"PUBLISHED",createdAt:stamp(),createdBy:auth.currentUser.uid});T("");B("");}catch(e){E(e.message);}};return <><Heading title="Announcements" sub="Share updates with the Glory community."/><div className="cols"><section className="panel editor"><h3>Compose announcement</h3><form className="stack-form" onSubmit={publish}><label>Type<select value={kind} onChange={e=>K(e.target.value)}><option>ANNOUNCEMENT</option><option>NEW_SONGS</option><option>EVENT</option><option>MAINTENANCE</option></select></label><label>Headline<input value={title} onChange={e=>T(e.target.value)} required/></label><label>Message<textarea rows="6" value={body} onChange={e=>B(e.target.value)} required/></label>{error&&<p className="error-box">{error}</p>}<button className="primary-btn">Publish announcement</button><small className="hint">This writes RTDB data only. Push notifications require a trusted Cloud Function; FCM is not sent from the browser.</small></form></section><section className="panel"><h3>Recent messages</h3>{Object.entries(value||{}).map(([id,x])=><div className="announcement"><small>{x.type}</small><b>{x.title}</b><p>{x.body}</p></div>)}{!value&&<Empty title="No announcements yet" text="Published messages appear here."/>}</section></div></>;}

const DAILY_LANGUAGES=[["en","English"],["hi","Hindi"],["mr","Marathi"],["gu","Gujarati"]];
const emptyDailyVerse=(order=1)=>({en:{text:"",reference:""},hi:{text:"",reference:""},mr:{text:"",reference:""},gu:{text:"",reference:""},order,active:true});
function DailyVerses(){
 const {user}=useAuth(),{value,error}=useData("dailyVerses"),[editing,setEditing]=useState(null),[form,setForm]=useState(emptyDailyVerse()),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[saveError,setSaveError]=useState("");
 const items=Object.entries(value||{}).map(([id,item])=>({id,...(item||{})})).sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0)||a.id.localeCompare(b.id));
 const beginCreate=()=>{setEditing("new");setForm(emptyDailyVerse(items.reduce((m,x)=>Math.max(m,Number(x.order)||0),0)+1));setMessage("");setSaveError("");};
 const beginEdit=item=>{setEditing(item.id);setForm({...emptyDailyVerse(),...item,en:{text:item.en?.text||"",reference:item.en?.reference||""},hi:{text:item.hi?.text||"",reference:item.hi?.reference||""},mr:{text:item.mr?.text||"",reference:item.mr?.reference||""},gu:{text:item.gu?.text||"",reference:item.gu?.reference||""},order:Number(item.order)||1,active:item.active===true});setMessage("");setSaveError("");};
 const changeTranslation=(code,key,val)=>setForm(current=>({...current,[code]:{...(current[code]||{}),[key]:val}}));
 const save=async e=>{
  e.preventDefault();setSaveError("");setMessage("");
  const missing=DAILY_LANGUAGES.filter(([code])=>!String(form[code]?.text||"").trim()||!String(form[code]?.reference||"").trim());
  if(missing.length){setSaveError("Complete both verse text and Bible reference for all four languages: "+missing.map(x=>x[1]).join(", ")+".");return;}
  const order=Number(form.order);
  if(!Number.isInteger(order)||order<1){setSaveError("Order must be a positive whole number.");return;}
  if(!user?.uid){setSaveError("Your sign-in session has expired. Sign in again.");return;}
  setBusy(true);
  try{
   const id=editing==="new"?push(ref(database,"dailyVerses")).key:editing;
   if(!id)throw new Error("Could not create a verse ID.");
   const record={en:{text:form.en.text.trim(),reference:form.en.reference.trim()},hi:{text:form.hi.text.trim(),reference:form.hi.reference.trim()},mr:{text:form.mr.text.trim(),reference:form.mr.reference.trim()},gu:{text:form.gu.text.trim(),reference:form.gu.reference.trim()},order,active:form.active===true,updatedAt:stamp(),updatedBy:user.uid};
   await set(ref(database,"dailyVerses/"+id),record);
   setEditing(null);setForm(emptyDailyVerse());setMessage(editing==="new"?"Daily verse added successfully.":"Daily verse updated successfully.");
  }catch(err){setSaveError(err.message||"Could not save this verse.");}
  finally{setBusy(false);}
 };
 const deleteVerse=async item=>{
  if(!window.confirm("Delete this Daily Verse permanently? This cannot be undone."))return;
  setSaveError("");setMessage("");
  try{await remove(ref(database,"dailyVerses/"+item.id));if(editing===item.id)setEditing(null);setMessage("Daily verse deleted.");}
  catch(err){setSaveError(err.message||"Could not delete this verse.");}
 };
 return <><Heading title="Daily verses" sub="Manage the multilingual scripture collection used by the Glory Android app." action={<button className="primary-btn" onClick={beginCreate}>＋ Add verse</button>}/>
 <div className="daily-verse-summary"><div><strong>{items.length}</strong><span>Total verses</span></div><div><strong>{items.filter(x=>x.active===true).length}</strong><span>Active in rotation</span></div><div><strong>{items.filter(x=>x.active!==true).length}</strong><span>Inactive</span></div><p>Android selects one active verse per day. The same verse is shown to every user; language preferences only change the translation.</p></div>
 {(error||saveError)&&<p className="error-box">{error||saveError}</p>}{message&&<p className="daily-verse-success">{message}</p>}
 {editing!==null&&<section className="panel daily-verse-editor"><div className="panel-title"><div><small className="eyebrow">{editing==="new"?"NEW SCRIPTURE":"EDIT SCRIPTURE"}</small><h3>{editing==="new"?"Add daily verse":"Edit daily verse"}</h3></div><button type="button" className="secondary-btn" onClick={()=>setEditing(null)}>Cancel</button></div>
 <form onSubmit={save}><div className="daily-verse-language-grid">{DAILY_LANGUAGES.map(([code,label])=><section className="daily-verse-language" key={code}><header><b>{label}</b><span>{code.toUpperCase()}</span></header><label>Verse text<textarea rows="4" value={form[code]?.text||""} onChange={e=>changeTranslation(code,"text",e.target.value)} placeholder={"Enter "+label+" verse text"} required/></label><label>Bible reference<input value={form[code]?.reference||""} onChange={e=>changeTranslation(code,"reference",e.target.value)} placeholder={code==="en"?"Psalm 23:1":"Enter reference in "+label} required/></label></section>)}</div>
 <div className="daily-verse-options"><label>Rotation order<input type="number" min="1" step="1" value={form.order} onChange={e=>setForm(x=>({...x,order:e.target.value}))}/></label><label className="daily-verse-active"><input type="checkbox" checked={form.active===true} onChange={e=>setForm(x=>({...x,active:e.target.checked}))}/> Active — include in random daily rotation</label></div>
 {saveError&&<p className="error-box">{saveError}</p>}<div className="daily-verse-form-actions"><button type="button" className="secondary-btn" onClick={()=>setEditing(null)} disabled={busy}>Cancel</button><button type="submit" className="primary-btn" disabled={busy}>{busy?"Saving…":editing==="new"?"Add verse":"Save changes"}</button></div></form></section>}
 <section className="panel table-panel daily-verse-list"><div className="panel-title"><h3>Verse collection</h3><small>{items.length} records · sorted by order</small></div>
 {!items.length?<Empty title="No Daily Verses yet" text="Add your first scripture in all four languages to begin the Android daily rotation."/>:<div className="scroll"><table><thead><tr><th>ORDER</th><th>VERSE</th><th>TRANSLATIONS</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{items.map(item=><tr key={item.id}><td><b>{Number(item.order)||"—"}</b></td><td><b>{item.en?.reference||"No English reference"}</b><small>{item.en?.text||"No English text"}</small></td><td><div className="daily-verse-language-tags">{DAILY_LANGUAGES.map(([code,label])=><span className={item[code]?.text&&item[code]?.reference?"complete":"incomplete"} key={code}>{code.toUpperCase()}</span>)}</div></td><td><em className={"pill "+(item.active===true?"published":"archived")}>{item.active===true?"ACTIVE":"INACTIVE"}</em></td><td><button className="link-button" onClick={()=>beginEdit(item)}>Edit</button>　<button className="link-button danger-link" onClick={()=>deleteVerse(item)}>Delete</button></td></tr>)}</tbody></table></div>}</section>
 <p className="notice">All four translations and references are entered manually. Changes are saved to Firebase at <code>/dailyVerses</code>. Android reads this collection; it does not manage or write verses.</p></>;
}

function Settings(){const {value:s}=useData("songs"),{value:d,error}=useData("dailyVerses");const verses=Object.values(d||{}),active=verses.filter(x=>x?.active===true).length;return <><Heading title="System settings" sub="Firebase-backed content health and configuration."/><div className="stats">{[["Firebase project","glory-68505"],["Song records",Object.keys(s||{}).length],["Active daily verses",active],["Connection","Live"]].map(x=><div className="stat" key={x[0]}><small>{x[0]}</small><strong>{x[1]}</strong></div>)}</div><section className="panel editor daily"><h3>Daily Verse collection</h3><p className="hint">Daily scripture content is managed in the dedicated multilingual collection. The legacy /dailyVerse node is left untouched for rollback compatibility.</p>{error&&<p className="error-box">{error}</p>}<p><b>{verses.length}</b> total verses · <b>{active}</b> active in rotation</p><Link className="primary-btn" to="/admin/daily-verses">Manage Daily Verses →</Link></section><p className="notice">CMS does not change Firebase rules or Cloud Functions. Verify least-privilege rules for all managed RTDB paths before production.</p></>;}
const DEVANAGARI_LETTERS=["अ","आ","इ","ई","उ","ऊ","ऋ","ए","ऐ","ओ","औ","क","ख","ग","घ","ङ","च","छ","ज","झ","ञ","ट","ठ","ड","ढ","ण","त","थ","द","ध","न","प","फ","ब","भ","म","य","र","ल","ळ","व","श","ष","स","ह","क्ष","ज्ञ"];
function applyMetaTag(attribute,key,value){
 const selector="meta["+attribute+"=\""+key+"\"]";
 let node=document.head.querySelector(selector),created=false;
 if(!node){node=document.createElement("meta");node.setAttribute(attribute,key);document.head.appendChild(node);created=true;}
 const previous=node.getAttribute("content");
 node.setAttribute("content",value);
 return ()=>{if(created)node.remove();else if(previous===null)node.removeAttribute("content");else node.setAttribute("content",previous);};
}
const ENGLISH_LETTERS="ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
function PublicSongCard({song,onOpen}){
 const videoAvailable=Boolean(getYouTubeVideoId(song.youtubeUrl));
 const titleLanguage=String(song.songLanguage||"").toLowerCase();
 const titleLang=titleLanguage.includes("hindi")?"hi":titleLanguage.includes("marathi")?"mr":titleLanguage.includes("gujarati")?"gu":titleLanguage.includes("gamit")?"gbl":titleLanguage.includes("english")?"en":undefined;
 const categoryValue=String(song.songCategory||"").toLowerCase();
 const languageValue=String(song.songLanguage||"").toLowerCase();
 const toneValue=["prayer","christmas","easter","praise"].some(name=>categoryValue.includes(name))?categoryValue:(languageValue||categoryValue);
 const tone=toneValue.includes("prayer")?"prayer":toneValue.includes("christmas")||toneValue.includes("easter")?"seasonal":toneValue.includes("praise")?"praise":toneValue.includes("hindi")||toneValue.includes("marathi")||toneValue.includes("gujarati")||toneValue.includes("gamit")?"regional":toneValue.includes("english")?"english":toneValue.includes("worship")?"worship":"default";
 return <Link to={"/song/"+song.firebaseKey} className="public-song-card" aria-label={"Open "+song.songTitle} onClick={onOpen}>
  <span className="public-song-thumbnail" data-tone={tone} data-has-video={videoAvailable?"true":"false"} data-letter={Array.from(String(song.songTitle||"♫").trim())[0]||"♫"}>
   <img src={getSongListCover(song)} alt="" loading="lazy" decoding="async" onError={handleSongThumbnailError}/>
   <span className="song-thumbnail-music" aria-hidden="true">♫</span><span className="song-thumbnail-play" aria-hidden="true">▶</span>
  </span>
  <span className="song-card-main"><b lang={titleLang}>{song.songTitle}</b><span className="song-card-chips"><small>{song.songLanguage||"Language not set"}</small><small>{song.songCategory||"Uncategorized"}</small></span></span>
 </Link>;
}
function PublicHome(){
 const {theme}=useTheme(),location=useLocation();
 useEffect(()=>{
  const previousTitle=document.title;
  document.title="Glory Song Library | Worship Songs";
  const image=window.location.origin+process.env.PUBLIC_URL+"/glory-logo.svg";
  const restore=[
   applyMetaTag("name","description","Explore the Glory worship song library: lyrics, songs and worship resources in Hindi, English, Gamit, Marathi, Gujarati and more."),
   applyMetaTag("property","og:title","Glory Song Library"),
   applyMetaTag("property","og:description","A multilingual worship song library for communities to sing with one heart."),
   applyMetaTag("property","og:type","website"),
   applyMetaTag("property","og:image",image),
   applyMetaTag("property","og:url",window.location.href)
  ];
  return ()=>{document.title=previousTitle;restore.reverse().forEach(reset=>reset());};
 },[]);
 const {value:s,error}=usePublicSongs(),{value:d}=useData("dailyVerse"),{value:config}=useData("appConfig");
 const [queryText,setQueryText]=useState(""),[activeTab,setActiveTab]=useState("songs"),[script,setScript]=useState("devanagari"),[filtersOpen,setFiltersOpen]=useState(false),[searchOpen,setSearchOpen]=useState(false),[mobileNavOpen,setMobileNavOpen]=useState(false);
 const [debouncedQueryText,setDebouncedQueryText]=useState("");
 useEffect(()=>{const timer=setTimeout(()=>setDebouncedQueryText(queryText),180);return ()=>clearTimeout(timer);},[queryText]);
 const searchInputRef=useRef(null);
 useEffect(()=>{
  const focusSearch=event=>{
   if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){
    event.preventDefault();searchInputRef.current?.focus();
   }
  };
  window.addEventListener("keydown",focusSearch);
  return ()=>window.removeEventListener("keydown",focusSearch);
 },[]);
 const [language,setLanguage]=useState("ALL"),[category,setCategory]=useState("ALL"),[sort,setSort]=useState("title"),[letter,setLetter]=useState(""),[visibleCount,setVisibleCount]=useState(12);
 const saveLibraryState=()=>{try{sessionStorage.setItem("glory-public-library-state",JSON.stringify({queryText,language,category,sort,activeTab,script,letter,visibleCount,scrollY:window.scrollY}));}catch{}};
 const preserveLibrary=Boolean(location.state?.preserveLibrary),songsLoaded=Boolean(s);
 useEffect(()=>{
  if(!preserveLibrary||!songsLoaded)return;
  try{
   const saved=JSON.parse(sessionStorage.getItem("glory-public-library-state")||"null");
   if(!saved)return;
   setQueryText(saved.queryText||"");setDebouncedQueryText(saved.queryText||"");
   setLanguage(saved.language||"ALL");setCategory(saved.category||"ALL");
   setSort(saved.sort||"title");setActiveTab(saved.activeTab||"songs");
   setScript(saved.script||"devanagari");restoreScrollRef.current=true;setLetter(saved.letter||"");
   setVisibleCount(Math.max(12,Number(saved.visibleCount)||12));
   requestAnimationFrame(()=>requestAnimationFrame(()=>{window.scrollTo(0,Number(saved.scrollY)||0);restoreScrollRef.current=false;}));
  }catch{}
 },[location.key,preserveLibrary,songsLoaded]);
 const resultsRef=useRef(null);
 const restoreScrollRef=useRef(false);
 const activeFilterCount=(language!=="ALL"?1:0)+(category!=="ALL"?1:0)+(sort!=="title"?1:0)+(queryText.trim()?1:0)+(letter?1:0);
 useEffect(()=>{if(letter&&!restoreScrollRef.current)resultsRef.current?.scrollIntoView({behavior:"smooth",block:"start"});},[letter]);
 const allSongs=Object.entries(s||{}).map(([id,v])=>norm(id,v));
 const languages=mergeTaxonomyOptions(DEFAULT_LANGUAGES,config?.languages,allSongs.map(x=>x.songLanguage));
 const categories=mergeTaxonomyOptions(DEFAULT_CATEGORIES,config?.categories,allSongs.map(x=>x.songCategory));
 const timestampOf=value=>typeof value==="number"?value:(Date.parse(value)||0);
 const recentSongs=[...allSongs].sort((a,b)=>timestampOf(b.createdAt||b.updatedAt)-timestampOf(a.createdAt||a.updatedAt)).slice(0,8);
 const searchSuggestions=queryText.trim()?allSongs.filter(song=>String(song.songTitle||"").toLocaleLowerCase().includes(queryText.trim().toLocaleLowerCase())).slice(0,6):recentSongs.slice(0,5);
 const preferredQuick=["Hindi","English","Gamit","Worship","Christmas"];
 const quickItems=["All",...preferredQuick.filter(name=>languages.some(x=>taxonomyKey(x)===taxonomyKey(name))||categories.some(x=>taxonomyKey(x)===taxonomyKey(name))),...([...languages,...categories].filter(name=>!preferredQuick.some(x=>taxonomyKey(x)===taxonomyKey(name))).slice(0,4))];
 const getFirstLetter=title=>{const value=String(title||"").trim();if(!value)return "";if(script==="devanagari"){const conjunct=["क्ष","ज्ञ"];const match=conjunct.find(prefix=>value.startsWith(prefix));if(match)return match;}return Array.from(value)[0].toLocaleUpperCase();};
 const isDevanagari=title=>/[\u0900-\u097F]/.test(String(title||"").trim());
 const isEnglish=title=>/[A-Za-z]/.test(String(title||"").trim());
 const filtered=allSongs.filter(song=>{
  const title=String(song.songTitle||"");
  const matchesScript=activeTab!=="letters"||(script==="devanagari"?isDevanagari(title):isEnglish(title));
  const matchesQuery=[song.songTitle,song.songNo,song.artist,song.author,song.songLanguage,song.songCategory].join(" ").toLocaleLowerCase().includes(debouncedQueryText.trim().toLocaleLowerCase());
  const matchesLanguage=language==="ALL"||taxonomyKey(song.songLanguage)===taxonomyKey(language);
  const matchesCategory=category==="ALL"||taxonomyKey(song.songCategory)===taxonomyKey(category);
  const matchesLetter=!letter||getFirstLetter(title)===letter;
  return matchesScript&&matchesQuery&&matchesLanguage&&matchesCategory&&matchesLetter;
 }).sort((a,b)=>{
  if(sort==="title")return String(a.songTitle||"").localeCompare(String(b.songTitle||""),undefined,{sensitivity:"base"});
  if(sort==="number")return (Number(a.songNo)||Infinity)-(Number(b.songNo)||Infinity)||String(a.songTitle||"").localeCompare(String(b.songTitle||""));
  if(sort==="language")return String(a.songLanguage||"").localeCompare(String(b.songLanguage||""))||String(a.songTitle||"").localeCompare(String(b.songTitle||""));
  if(sort==="recent")return (Number(b.updatedAt)||0)-(Number(a.updatedAt)||0);
  return 0;
 });
 const letters=script==="devanagari"?DEVANAGARI_LETTERS:ENGLISH_LETTERS;
 const availableLetters=new Set(allSongs.filter(song=>script==="devanagari"?isDevanagari(song.songTitle):isEnglish(song.songTitle)).map(song=>getFirstLetter(song.songTitle)));
 const shown=filtered.slice(0,visibleCount);
 const updateFilter=(setter,value)=>{setter(value);setVisibleCount(12);};
 return <div className="public">
  <header><Link to="/" className={`public-brand public-brand-${theme}`} aria-label="Glory Song Library"><img className="public-brand-icon" src={`${process.env.PUBLIC_URL}/glory-logo.svg`} alt="" /><span className="public-brand-copy"><b>Glory</b><small>Song Library</small></span></Link><nav className={"public-header-links"+(mobileNavOpen?" menu-open":"")} aria-label="Main navigation"><a href="#all-songs" className={activeTab==="songs"?"active":""} onClick={()=>{setActiveTab("songs");setMobileNavOpen(false);}}>Songs</a><a href="#letters-mode" className={activeTab==="letters"?"active":""} onClick={()=>{setActiveTab("letters");setLetter("");setMobileNavOpen(false);}}>Letters</a><a href="#browse-languages" onClick={()=>setMobileNavOpen(false)}>Languages</a><Link className="secondary-btn" to="/login">Editor sign in</Link></nav><PublicThemeToggle/><button type="button" className="public-menu-toggle" aria-label="Toggle navigation menu" aria-expanded={mobileNavOpen} onClick={()=>setMobileNavOpen(open=>!open)}>☰</button></header>
  <section className="hero"><span className="hero-kicker">A LIBRARY FOR WORSHIP</span><h1>Sing with <em>one heart.</em></h1><p>Find the songs, lyrics and chords that bring your community together.</p>
   <div className="public-search-wrap" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setSearchOpen(false);}}>
    <div className="public-search"><span aria-hidden="true">⌕</span><input ref={searchInputRef} value={queryText} onFocus={()=>setSearchOpen(true)} onChange={e=>{updateFilter(setQueryText,e.target.value);setSearchOpen(true);}} placeholder="Search songs, lyrics, language or category…" aria-label="Search songs" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={searchOpen} aria-controls="glory-search-suggestions"/>{queryText&&<button type="button" onClick={()=>{updateFilter(setQueryText,"");setSearchOpen(true);}} aria-label="Clear search">×</button>}<kbd>Ctrl / ⌘ K</kbd></div>
    {searchOpen&&<div className="search-suggestions" id="glory-search-suggestions" role="listbox" aria-label={queryText.trim()?"Matching songs":"Recent songs"}>{searchSuggestions.length?<><small>{queryText.trim()?"MATCHING SONGS":"RECENT SONGS"}</small>{searchSuggestions.map(song=><Link key={song.firebaseKey} to={"/song/"+song.firebaseKey} role="option" onClick={()=>{saveLibraryState();setSearchOpen(false);}}><span>♫</span><b>{song.songTitle}</b><small>{song.songLanguage||"Language not set"}</small></Link>)}</>:<p>No matching song titles.</p>}</div>}
   </div>
   <div className="hero-quick-filters" aria-label="Quick song filters">{quickItems.map(item=>{const isAll=item==="All";const isLanguage=languages.some(x=>taxonomyKey(x)===taxonomyKey(item));const active=isAll?language==="ALL"&&category==="ALL":isLanguage?taxonomyKey(language)===taxonomyKey(item):taxonomyKey(category)===taxonomyKey(item);return <button type="button" key={item} className={active?"active":""} onClick={()=>{if(isAll){setLanguage("ALL");setCategory("ALL");}else if(isLanguage){setLanguage(item);setCategory("ALL");}else{setCategory(item);setLanguage("ALL");}setLetter("");setVisibleCount(12);setActiveTab("songs");}}>{item}</button>;})}</div>
   <div className="hero-meta"><span>♫ {allSongs.length} songs</span><span>·</span><span>Multiple languages</span></div>
  </section>
  {d&&<section className="daily"><small>TODAY'S VERSE</small><p>“{d.text}”</p><b>{d.reference}</b></section>}
  <section className="discovery-section recent-section" aria-labelledby="recent-heading">
   <div className="discovery-heading"><div><span className="section-kicker">FRESH TO THE LIBRARY</span><h2 id="recent-heading">Recently added</h2><p>New songs and updates for your next time of worship.</p></div></div>
   {recentSongs.length?<div className="recent-song-row">{recentSongs.map(song=><PublicSongCard song={song} key={song.firebaseKey} onOpen={saveLibraryState}/>)}</div>:<p className="discovery-empty">New songs will appear here as they are published.</p>}
  </section>
  <section className="discovery-section" id="browse-languages" aria-labelledby="languages-heading">
   <div className="discovery-heading"><div><span className="section-kicker">FIND YOUR LANGUAGE</span><h2 id="languages-heading">Browse by language</h2><p>Explore songs in the language your community sings.</p></div></div>
   <div className="browse-tile-grid language-tiles">{languages.map(name=>{const count=allSongs.filter(song=>taxonomyKey(song.songLanguage)===taxonomyKey(name)).length;return <button type="button" className="browse-tile" key={name} onClick={()=>{setLanguage(name);setCategory("ALL");setActiveTab("songs");setLetter("");setVisibleCount(12);document.getElementById("all-songs")?.scrollIntoView({behavior:"smooth"});}}><span className="browse-tile-icon" aria-hidden="true">文</span><span><b>{name}</b><small>{count} {count===1?"song":"songs"}</small></span><i aria-hidden="true">↗</i></button>;})}</div>
  </section>
  <section className="discovery-section" id="browse-categories" aria-labelledby="categories-heading">
   <div className="discovery-heading"><div><span className="section-kicker">BROWSE BY THEME</span><h2 id="categories-heading">Browse by category</h2><p>Find praise, worship, prayer and seasonal songs.</p></div></div>
   <div className="browse-tile-grid category-tiles">{categories.map(name=>{const count=allSongs.filter(song=>taxonomyKey(song.songCategory)===taxonomyKey(name)).length;return <button type="button" className="browse-tile" key={name} onClick={()=>{setCategory(name);setLanguage("ALL");setActiveTab("songs");setLetter("");setVisibleCount(12);document.getElementById("all-songs")?.scrollIntoView({behavior:"smooth"});}}><span className="browse-tile-icon" aria-hidden="true">♫</span><span><b>{name}</b><small>{count} {count===1?"song":"songs"}</small></span><i aria-hidden="true">↗</i></button>;})}</div>
  </section>
  <section className="library" id="all-songs">
   <div className="library-heading"><div><span className="section-kicker">THE COMPLETE COLLECTION</span><h2>All songs</h2><p>Search, filter, sort or browse by the first letter.</p></div></div>
   <div className="public-tabs" role="tablist" aria-label="Library browsing mode">
    <button type="button" role="tab" aria-selected={activeTab==="songs"} className={activeTab==="songs"?"active":""} onClick={()=>{setActiveTab("songs");setLetter("");setVisibleCount(12);}}>♫ <span>Songs</span></button>
    <button id="letters-mode" type="button" role="tab" aria-selected={activeTab==="letters"} className={activeTab==="letters"?"active":""} onClick={()=>{setActiveTab("letters");setLetter("");setVisibleCount(12);}}>⌗ <span>Letters</span></button>
   </div>
   <button type="button" className="public-filter-toggle" aria-expanded={filtersOpen} aria-controls="public-library-filters" onClick={()=>setFiltersOpen(open=>!open)}><span>☷</span> Filters{activeFilterCount>0&&<span className="filter-count">{activeFilterCount}</span>}<span className="filter-toggle-chevron" aria-hidden="true">{filtersOpen?"⌃":"⌄"}</span></button>
   <div className={`public-controls${filtersOpen?" filters-open":""}`} id="public-library-filters">
    <label className="public-filter"><span>Language</span><select value={language} onChange={e=>updateFilter(setLanguage,e.target.value)}><option value="ALL">All languages</option>{languages.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
    <label className="public-filter"><span>Category</span><select value={category} onChange={e=>updateFilter(setCategory,e.target.value)}><option value="ALL">All categories</option>{categories.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
    <label className="public-filter"><span>Sort by</span><select value={sort} onChange={e=>updateFilter(setSort,e.target.value)}><option value="title">Title (A–Z)</option><option value="number">Song number</option><option value="language">Language</option><option value="recent">Recently updated</option></select></label>
    {(language!=="ALL"||category!=="ALL"||queryText||letter)&&<button className="clear-filters" type="button" onClick={()=>{setQueryText("");setLanguage("ALL");setCategory("ALL");setLetter("");setVisibleCount(12);}}>Clear filters</button>}
   </div>
   {activeTab==="letters"&&<div className={"letter-browser"+(letter?" has-selection":"")}>
    <div className="letter-browser-head"><div><b>Browse by first letter</b><small>Choose the writing system used by song titles.</small></div><div className="script-switch" role="group" aria-label="Letter script"><button type="button" className={script==="devanagari"?"active":""} onClick={()=>{setScript("devanagari");setLetter("");setVisibleCount(12);}}>देवनागरी</button><button type="button" className={script==="english"?"active":""} onClick={()=>{setScript("english");setLetter("");setVisibleCount(12);}}>English</button></div></div>
    {letter?<div className="selected-letter-chip"><span>{letter}</span><button type="button" onClick={()=>setLetter("")} aria-label="Clear selected letter">×</button></div>:<><div className="letter-list">{letters.map(char=><button type="button" key={char} disabled={!availableLetters.has(char)} aria-disabled={!availableLetters.has(char)} className={letter===char?"selected":""} onClick={()=>updateFilter(setLetter,letter===char?"":char)}>{char}</button>)}</div><p className="letter-hint">Select a letter to narrow the song list.</p></>}
   </div>}
   {error&&<p className="error-box">{error}</p>}
   <div className="public-results-head" ref={resultsRef}><span>{activeTab==="letters"?(letter?"Songs beginning with "+letter:(script==="devanagari"?"Devanagari titles":"English titles")):"All published songs"}</span><span>{s===null?"Loading…":`Showing ${shown.length} of ${filtered.length}`}</span></div>
   {s===null?<div className="public-grid public-skeleton-grid" aria-label="Loading songs" aria-busy="true">{Array.from({length:8},(_,index)=><div className="public-song-skeleton" key={index}><span/><div><b/><small/></div></div>)}</div>:shown.length?<div className="public-grid">{shown.map(song=><PublicSongCard song={song} key={song.firebaseKey} onOpen={saveLibraryState}/>) }</div>:<div className="public-empty"><span>♫</span><b>No songs found</b><p>Try another search, letter or filter to explore the library.</p><button type="button" onClick={()=>{setQueryText("");setLanguage("ALL");setCategory("ALL");setLetter("");setVisibleCount(12);}}>Reset search and filters</button></div>}
   {shown.length<filtered.length&&<div className="load-more-wrap"><button type="button" className="load-more" onClick={()=>setVisibleCount(n=>n+12)}>Load 12 more songs <span>↓</span></button></div>}
  </section>
  <footer><div className="public-footer-brand"><img src={`${process.env.PUBLIC_URL}/glory-logo.svg`} alt="" /><b>Glory</b><span>Made for worship, shared in community.</span></div><nav aria-label="Footer navigation"><a href="#all-songs">Songs</a><a href="#browse-languages">Languages</a><Link to="/login">Editor sign in</Link></nav><small>© {new Date().getFullYear()} Glory Song Library</small></footer>
 </div>;
}
function PublicSong(){
 const {id}=useParams(),{value,error}=usePublicSongs(),s=value?.[id]&&norm(id,value[id]),[fontSize,setFontSize]=useState(18);
 const songLoaded=Boolean(s),songTitle=s?.songTitle||"",songLanguage=s?.songLanguage||"";
 useEffect(()=>{
  if(!songLoaded)return;
  const previousTitle=document.title;
  document.title=songTitle+" | Glory Song Library";
  const image=window.location.origin+process.env.PUBLIC_URL+"/glory-logo.svg";
  const description="Read the lyrics for "+songTitle+" in the Glory worship song library. "+(songLanguage||"Multilingual")+" worship songs and resources.";
  const restore=[
   applyMetaTag("name","description",description),
   applyMetaTag("property","og:title",songTitle+" | Glory Song Library"),
   applyMetaTag("property","og:description",description),
   applyMetaTag("property","og:type","article"),
   applyMetaTag("property","og:image",image),
   applyMetaTag("property","og:url",window.location.href),
   applyMetaTag("name","twitter:card","summary")
  ];
  return ()=>{document.title=previousTitle;restore.reverse().forEach(reset=>reset());};
 },[id,songTitle,songLanguage,songLoaded]);
 const [videoOpen,setVideoOpen]=useState(()=>{try{return sessionStorage.getItem("glory-reader-video:"+id)==="open";}catch{return false;}});
 const [isFavorite,setIsFavorite]=useState(()=>{try{return JSON.parse(localStorage.getItem("glory-favorite-songs")||"[]").includes(id);}catch{return false;}});
 const clampSize=n=>Math.max(14,Math.min(36,n));
 const languageTag=lang=>{const v=String(lang||"").toLowerCase();if(v.includes("hindi"))return "hi";if(v.includes("marathi"))return "mr";if(v.includes("gujarati"))return "gu";if(v.includes("gamit"))return "gbl";if(v.includes("english"))return "en";return undefined;};
 useEffect(()=>{try{sessionStorage.setItem("glory-reader-video:"+id,videoOpen?"open":"closed");}catch{}},[id,videoOpen]);
 useEffect(()=>{if(!songLoaded)return;let lock=null,active=true;const request=async()=>{try{if("wakeLock" in navigator){lock=await navigator.wakeLock.request("screen");if(!active)await lock.release();}}catch{}};request();const release=()=>{if(lock)lock.release().catch(()=>{});};document.addEventListener("visibilitychange",request);return()=>{active=false;document.removeEventListener("visibilitychange",request);release();};},[songLoaded]);
 const shareSong=async()=>{const url=window.location.href;try{if(navigator.share)await navigator.share({title:s?.songTitle||"Glory song",url});else if(navigator.clipboard)await navigator.clipboard.writeText(url);}catch{}};
 const toggleFavorite=()=>{try{const saved=JSON.parse(localStorage.getItem("glory-favorite-songs")||"[]");const next=Array.isArray(saved)?saved:[];const updated=isFavorite?next.filter(songId=>songId!==id):[...new Set([...next,id])];localStorage.setItem("glory-favorite-songs",JSON.stringify(updated));setIsFavorite(!isFavorite);}catch{}};
 const cleanLine=text=>String(text??"").replace(/\\.{3,}/g,"…");
 return <div className="public-reader">
  <div className="reader-header" id="reader-top"><Link className="reader-back" to="/" state={{preserveLibrary:true}}>← Explore library</Link><div className="reader-tools"><button type="button" className="reader-size-btn" onClick={()=>setFontSize(n=>clampSize(n-2))} aria-label="Decrease lyrics font size" title="Decrease font size">A−</button><span className="reader-size-value" aria-live="polite">{fontSize}px</span><button type="button" className="reader-size-btn" onClick={()=>setFontSize(n=>clampSize(n+2))} aria-label="Increase lyrics font size" title="Increase font size">A+</button><ReaderThemeToggle/></div></div>
  {s?<article style={{"--reader-lyrics-size":fontSize+"px"}} lang={languageTag(s.songLanguage)}>
   <div className="reader-song-tags"><span>{s.songLanguage||"Language not set"}</span><span>{s.songCategory||"Uncategorized"}</span></div><h1>{s.songTitle}</h1><p className="reader-song-meta">Key: {s.originalKey||"—"}{s.tempo?" · "+s.tempo+" BPM":""}</p>
   <div className="reader-actions"><button type="button" className="reader-icon-button reader-share-button" onClick={shareSong} aria-label="Share song" title="Share song"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.6 6.6-4.2M8.7 13.4l6.6 4.2"/></svg></button><button type="button" className={"reader-icon-button reader-favorite-button"+(isFavorite?" is-favorite":"")} aria-label={isFavorite?"Remove from favorites":"Add to favorites"} title={isFavorite?"Remove from favorites":"Add to favorites"} aria-pressed={isFavorite} onClick={toggleFavorite}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.8 8.8c0 5.1-8.8 10.2-8.8 10.2S3.2 13.9 3.2 8.8A4.7 4.7 0 0 1 12 6.1a4.7 4.7 0 0 1 8.8 2.7Z"/></svg></button>{getYouTubeVideoId(s.youtubeUrl)&&<button type="button" className="reader-icon-button reader-video-toggle" aria-label={videoOpen?"Hide video":"Watch video"} title={videoOpen?"Hide video":"Watch video"} aria-expanded={videoOpen} onClick={()=>setVideoOpen(v=>!v)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{videoOpen?<><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5 0 8.5 4.5 9.5 7-.4 1-1.2 2.2-2.3 3.3"/><path d="M6.2 6.2C3.9 7.8 2.7 10 2.5 12c.5 1.2 1.8 3.3 4.3 4.8A10.5 10.5 0 0 0 12 19c1.1 0 2.1-.2 3-.5"/></>:<path d="m9 6 10 6-10 6z"/>}</svg><span>{videoOpen?"Hide video":"Watch video"}</span></button>}</div>
   {videoOpen&&getYouTubeVideoId(s.youtubeUrl)&&<div className="public-youtube-frame reader-video-frame"><iframe src={`https://www.youtube-nocookie.com/embed/${getYouTubeVideoId(s.youtubeUrl)}`} title={s.songTitle+" — YouTube video"} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen/></div>}
   {s.sections.map((x,i)=>{const lines=Array.isArray(x.lines)?x.lines:[];const visibleLines=i===0&&lines.length&&String(lines[0]?.text??"").trim().toLocaleLowerCase()===String(s.songTitle||"").trim().toLocaleLowerCase()?lines.slice(1):lines;return <section key={i}><h3>{x.title}</h3>{visibleLines.map((l,j)=><p key={j}>{cleanLine(l.text)}</p>)}</section>;})}<div className="reader-bottom-tools"><a href="#reader-top">↑ Back to top</a></div>
  </article>:error?<div className="public-empty"><b>Could not load this song</b><p>{error}</p><Link to="/">Return to the library</Link></div>:value===null?<LoadingIndicator label="Loading song…" className="glory-loading--reader" />:<div className="public-empty"><b>Song not found</b><p>This song may have been unpublished or the link may be incorrect.</p><Link to="/">Browse the Glory library</Link></div>}
 </div>;
}
function Setlist(){const {shareId}=useParams(),{value}=useData("sharedSetlists/"+shareId),{value:songs}=usePublicSongs();return <div className="public-reader"><div className="reader-header"><Link to="/">← Glory</Link><ThemeToggle/></div><article><small>SHARED WORSHIP SETLIST</small><h1>{value?.name||value?.title||"Worship setlist"}</h1>{arr(value?.songs||value?.items).map((x,i)=>{let id=typeof x==="string"?x:x.songId||x.id;return <p key={i}>{i+1}.　{songs?.[id]?.songTitle||x.title||id}</p>;})}{!value&&<p>Loading setlist…</p>}</article></div>;}
function Admin(){return <Shell><Routes><Route path="dashboard" element={<Dashboard/>}/><Route path="songs" element={<Songs/>}/><Route path="songs/new" element={<Guard permission="create"><SongEditor create/></Guard>}/><Route path="songs/:id/edit" element={<Guard permission="edit"><SongEditor/></Guard>}/><Route path="songs/:id/history" element={<History/>}/><Route path="reports" element={<Reports/>}/><Route path="taxonomy" element={<Guard permission="taxonomy"><Taxonomy/></Guard>}/><Route path="daily-verses" element={<Guard permission="dailyVerses"><DailyVerses/></Guard>}/><Route path="users" element={<Guard permission="roles"><Users/></Guard>}/><Route path="announcements" element={<Guard permission="announce"><Announcements/></Guard>}/><Route path="settings" element={<Guard permission="settings"><Settings/></Guard>}/><Route path="*" element={<Navigate to="dashboard" replace/>}/></Routes></Shell>;}
export default function GloryCMS(){return <HashRouter><ThemeProvider><Provider><Routes><Route path="/" element={<PublicHome/>}/><Route path="/song/:id" element={<PublicSong/>}/><Route path="/setlist/:shareId" element={<Setlist/>}/><Route path="/login" element={<Login/>}/><Route path="/admin/*" element={<Guard><Admin/></Guard>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></Provider></ThemeProvider></HashRouter>;}
