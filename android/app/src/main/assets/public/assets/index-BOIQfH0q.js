const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./pushNotifications-DgI5XR7D.js","./vendor-query-B1mkRUZb.js","./vendor-react-C4pmPBlm.js","./vendor-ui-FN6CObFt.js","./vendor-charts-DQ-_tamE.js","./vendor-supabase-Dj0Q1tER.js","./index-Bb1-Itr2.js","./web-DwmaduMA.js","./index-DnIqVgF7.js","./index-BoOt8u8L.js","./index.esm-CYdJsXx6.js","./index-B3D-mqrV.js","./Index-7W68L501.js","./ProfileSidebar-CAXrilgB.js","./StockLogo-BpmuHCgG.js","./csvExport-oF2eodQV.js","./index-Y0Kx1v9i.js","./useSubscription-Du7PzDMz.js","./AnimatedNumber-BQn2wPce.js","./NotificationCenter-DmBRm3ow.js","./DesktopLayout-BpKK_-Dy.js","./Portfolio-DC_11wvs.js","./TopBar-AQKLJgxr.js","./CryptoPage-_LnuDNNg.js","./binanceApi-DfzaYz3a.js","./CryptoLogo-mWp-V1wm.js","./ChartsPage-Bznd8mFd.js","./CreditConfirmPopup-CQ4uSgEW.js","./useCryptoData-l6y7KHEx.js","./BacktestPage-D7sshD6Y.js","./DisclaimerPage-5Won346j.js","./PrivacyPolicy-BMDDm1Sm.js","./TermsOfService-BmuxnPEC.js","./SipPage-BoQtrVNr.js","./SipCreateModal-DuRq6kga.js","./StockDetailPage-FjwvBbwf.js","./technicalSummaryEngine-CG_9Ef2z.js","./CryptoDetailPage-6RfFTR8o.js","./CreditsPage-DlnYW3to.js","./PricingPage-B7inf2va.js","./ProfilePage-hElIu5qb.js","./ResetPasswordPage-D7fKpU65.js","./AuthCallbackPage-BY-FJ7-_.js","./NativeAuthRelay-BZaNvM2V.js","./NotFound-Bn41NY0D.js","./web-BQR7MqsE.js"])))=>i.map(i=>d[i]);
import{j as d,Q as Cc,a as Nc}from"./vendor-query-B1mkRUZb.js";import{a as Ji,r as b,R as v,b as Oc,u as Wn,L as Uc,H as Lc,f as Mc,g as te}from"./vendor-react-C4pmPBlm.js";import{k as Zi,l as Qi,A as ea,m as ta,n as ra,o as na,p as jc,q as sa,r as Fc,s as Bc,t as Vc}from"./vendor-ui-FN6CObFt.js";import{c as ia}from"./vendor-charts-DQ-_tamE.js";import{c as $c}from"./vendor-supabase-Dj0Q1tER.js";(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const s of document.querySelectorAll('link[rel="modulepreload"]'))n(s);new MutationObserver(s=>{for(const i of s)if(i.type==="childList")for(const a of i.addedNodes)a.tagName==="LINK"&&a.rel==="modulepreload"&&n(a)}).observe(document,{childList:!0,subtree:!0});function r(s){const i={};return s.integrity&&(i.integrity=s.integrity),s.referrerPolicy&&(i.referrerPolicy=s.referrerPolicy),s.crossOrigin==="use-credentials"?i.credentials="include":s.crossOrigin==="anonymous"?i.credentials="omit":i.credentials="same-origin",i}function n(s){if(s.ep)return;s.ep=!0;const i=r(s);fetch(s.href,i)}})();const qc="modulepreload",Wc=function(t,e){return new URL(t,e).href},ks={},N=function(e,r,n){let s=Promise.resolve();if(r&&r.length>0){const a=document.getElementsByTagName("link"),o=document.querySelector("meta[property=csp-nonce]"),c=(o==null?void 0:o.nonce)||(o==null?void 0:o.getAttribute("nonce"));s=Promise.allSettled(r.map(l=>{if(l=Wc(l,n),l in ks)return;ks[l]=!0;const u=l.endsWith(".css"),p=u?'[rel="stylesheet"]':"";if(!!n)for(let w=a.length-1;w>=0;w--){const y=a[w];if(y.href===l&&(!u||y.rel==="stylesheet"))return}else if(document.querySelector(`link[href="${l}"]${p}`))return;const h=document.createElement("link");if(h.rel=u?"stylesheet":qc,u||(h.as="script"),h.crossOrigin="",h.href=l,c&&h.setAttribute("nonce",c),document.head.appendChild(h),u)return new Promise((w,y)=>{h.addEventListener("load",w),h.addEventListener("error",()=>y(new Error(`Unable to preload CSS for ${l}`)))})}))}function i(a){const o=new Event("vite:preloadError",{cancelable:!0});if(o.payload=a,window.dispatchEvent(o),!o.defaultPrevented)throw a}return s.then(a=>{for(const o of a||[])o.status==="rejected"&&i(o.reason);return e().catch(i)})};var aa,xs=Ji;aa=xs.createRoot,xs.hydrateRoot;var Rs=["light","dark"],Hc="(prefers-color-scheme: dark)",zc=b.createContext(void 0),Gc={setTheme:t=>{},themes:[]},Kc=()=>{var t;return(t=b.useContext(zc))!=null?t:Gc};b.memo(({forcedTheme:t,storageKey:e,attribute:r,enableSystem:n,enableColorScheme:s,defaultTheme:i,value:a,attrs:o,nonce:c})=>{let l=i==="system",u=r==="class"?`var d=document.documentElement,c=d.classList;${`c.remove(${o.map(w=>`'${w}'`).join(",")})`};`:`var d=document.documentElement,n='${r}',s='setAttribute';`,p=s?Rs.includes(i)&&i?`if(e==='light'||e==='dark'||!e)d.style.colorScheme=e||'${i}'`:"if(e==='light'||e==='dark')d.style.colorScheme=e":"",f=(w,y=!1,m=!0)=>{let g=a?a[w]:w,T=y?w+"|| ''":`'${g}'`,x="";return s&&m&&!y&&Rs.includes(w)&&(x+=`d.style.colorScheme = '${w}';`),r==="class"?y||g?x+=`c.add(${T})`:x+="null":g&&(x+=`d[s](n,${T})`),x},h=t?`!function(){${u}${f(t)}}()`:n?`!function(){try{${u}var e=localStorage.getItem('${e}');if('system'===e||(!e&&${l})){var t='${Hc}',m=window.matchMedia(t);if(m.media!==t||m.matches){${f("dark")}}else{${f("light")}}}else if(e){${a?`var x=${JSON.stringify(a)};`:""}${f(a?"x[e]":"e",!0)}}${l?"":"else{"+f(i,!1,!1)+"}"}${p}}catch(e){}}()`:`!function(){try{${u}var e=localStorage.getItem('${e}');if(e){${a?`var x=${JSON.stringify(a)};`:""}${f(a?"x[e]":"e",!0)}}else{${f(i,!1,!1)};}${p}}catch(t){}}();`;return b.createElement("script",{nonce:c,dangerouslySetInnerHTML:{__html:h}})});var Xc=t=>{switch(t){case"success":return Zc;case"info":return el;case"warning":return Qc;case"error":return tl;default:return null}},Yc=Array(12).fill(0),Jc=({visible:t,className:e})=>v.createElement("div",{className:["sonner-loading-wrapper",e].filter(Boolean).join(" "),"data-visible":t},v.createElement("div",{className:"sonner-spinner"},Yc.map((r,n)=>v.createElement("div",{className:"sonner-loading-bar",key:`spinner-bar-${n}`})))),Zc=v.createElement("svg",{xmlns:"http://www.w3.org/2000/svg",viewBox:"0 0 20 20",fill:"currentColor",height:"20",width:"20"},v.createElement("path",{fillRule:"evenodd",d:"M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z",clipRule:"evenodd"})),Qc=v.createElement("svg",{xmlns:"http://www.w3.org/2000/svg",viewBox:"0 0 24 24",fill:"currentColor",height:"20",width:"20"},v.createElement("path",{fillRule:"evenodd",d:"M9.401 3.003c1.155-2 4.043-2 5.197 0l7.355 12.748c1.154 2-.29 4.5-2.599 4.5H4.645c-2.309 0-3.752-2.5-2.598-4.5L9.4 3.003zM12 8.25a.75.75 0 01.75.75v3.75a.75.75 0 01-1.5 0V9a.75.75 0 01.75-.75zm0 8.25a.75.75 0 100-1.5.75.75 0 000 1.5z",clipRule:"evenodd"})),el=v.createElement("svg",{xmlns:"http://www.w3.org/2000/svg",viewBox:"0 0 20 20",fill:"currentColor",height:"20",width:"20"},v.createElement("path",{fillRule:"evenodd",d:"M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z",clipRule:"evenodd"})),tl=v.createElement("svg",{xmlns:"http://www.w3.org/2000/svg",viewBox:"0 0 20 20",fill:"currentColor",height:"20",width:"20"},v.createElement("path",{fillRule:"evenodd",d:"M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-5a.75.75 0 01.75.75v4.5a.75.75 0 01-1.5 0v-4.5A.75.75 0 0110 5zm0 10a1 1 0 100-2 1 1 0 000 2z",clipRule:"evenodd"})),rl=v.createElement("svg",{xmlns:"http://www.w3.org/2000/svg",width:"12",height:"12",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"1.5",strokeLinecap:"round",strokeLinejoin:"round"},v.createElement("line",{x1:"18",y1:"6",x2:"6",y2:"18"}),v.createElement("line",{x1:"6",y1:"6",x2:"18",y2:"18"})),nl=()=>{let[t,e]=v.useState(document.hidden);return v.useEffect(()=>{let r=()=>{e(document.hidden)};return document.addEventListener("visibilitychange",r),()=>window.removeEventListener("visibilitychange",r)},[]),t},xn=1,sl=class{constructor(){this.subscribe=t=>(this.subscribers.push(t),()=>{let e=this.subscribers.indexOf(t);this.subscribers.splice(e,1)}),this.publish=t=>{this.subscribers.forEach(e=>e(t))},this.addToast=t=>{this.publish(t),this.toasts=[...this.toasts,t]},this.create=t=>{var e;let{message:r,...n}=t,s=typeof(t==null?void 0:t.id)=="number"||((e=t.id)==null?void 0:e.length)>0?t.id:xn++,i=this.toasts.find(o=>o.id===s),a=t.dismissible===void 0?!0:t.dismissible;return this.dismissedToasts.has(s)&&this.dismissedToasts.delete(s),i?this.toasts=this.toasts.map(o=>o.id===s?(this.publish({...o,...t,id:s,title:r}),{...o,...t,id:s,dismissible:a,title:r}):o):this.addToast({title:r,...n,dismissible:a,id:s}),s},this.dismiss=t=>(this.dismissedToasts.add(t),t||this.toasts.forEach(e=>{this.subscribers.forEach(r=>r({id:e.id,dismiss:!0}))}),this.subscribers.forEach(e=>e({id:t,dismiss:!0})),t),this.message=(t,e)=>this.create({...e,message:t}),this.error=(t,e)=>this.create({...e,message:t,type:"error"}),this.success=(t,e)=>this.create({...e,type:"success",message:t}),this.info=(t,e)=>this.create({...e,type:"info",message:t}),this.warning=(t,e)=>this.create({...e,type:"warning",message:t}),this.loading=(t,e)=>this.create({...e,type:"loading",message:t}),this.promise=(t,e)=>{if(!e)return;let r;e.loading!==void 0&&(r=this.create({...e,promise:t,type:"loading",message:e.loading,description:typeof e.description!="function"?e.description:void 0}));let n=t instanceof Promise?t:t(),s=r!==void 0,i,a=n.then(async c=>{if(i=["resolve",c],v.isValidElement(c))s=!1,this.create({id:r,type:"default",message:c});else if(al(c)&&!c.ok){s=!1;let l=typeof e.error=="function"?await e.error(`HTTP error! status: ${c.status}`):e.error,u=typeof e.description=="function"?await e.description(`HTTP error! status: ${c.status}`):e.description;this.create({id:r,type:"error",message:l,description:u})}else if(e.success!==void 0){s=!1;let l=typeof e.success=="function"?await e.success(c):e.success,u=typeof e.description=="function"?await e.description(c):e.description;this.create({id:r,type:"success",message:l,description:u})}}).catch(async c=>{if(i=["reject",c],e.error!==void 0){s=!1;let l=typeof e.error=="function"?await e.error(c):e.error,u=typeof e.description=="function"?await e.description(c):e.description;this.create({id:r,type:"error",message:l,description:u})}}).finally(()=>{var c;s&&(this.dismiss(r),r=void 0),(c=e.finally)==null||c.call(e)}),o=()=>new Promise((c,l)=>a.then(()=>i[0]==="reject"?l(i[1]):c(i[1])).catch(l));return typeof r!="string"&&typeof r!="number"?{unwrap:o}:Object.assign(r,{unwrap:o})},this.custom=(t,e)=>{let r=(e==null?void 0:e.id)||xn++;return this.create({jsx:t(r),id:r,...e}),r},this.getActiveToasts=()=>this.toasts.filter(t=>!this.dismissedToasts.has(t.id)),this.subscribers=[],this.toasts=[],this.dismissedToasts=new Set}},ye=new sl,il=(t,e)=>{let r=(e==null?void 0:e.id)||xn++;return ye.addToast({title:t,...e,id:r}),r},al=t=>t&&typeof t=="object"&&"ok"in t&&typeof t.ok=="boolean"&&"status"in t&&typeof t.status=="number",ol=il,cl=()=>ye.toasts,ll=()=>ye.getActiveToasts(),Ae=Object.assign(ol,{success:ye.success,info:ye.info,warning:ye.warning,error:ye.error,custom:ye.custom,message:ye.message,promise:ye.promise,dismiss:ye.dismiss,loading:ye.loading},{getHistory:cl,getToasts:ll});function dl(t,{insertAt:e}={}){if(typeof document>"u")return;let r=document.head||document.getElementsByTagName("head")[0],n=document.createElement("style");n.type="text/css",e==="top"&&r.firstChild?r.insertBefore(n,r.firstChild):r.appendChild(n),n.styleSheet?n.styleSheet.cssText=t:n.appendChild(document.createTextNode(t))}dl(`:where(html[dir="ltr"]),:where([data-sonner-toaster][dir="ltr"]){--toast-icon-margin-start: -3px;--toast-icon-margin-end: 4px;--toast-svg-margin-start: -1px;--toast-svg-margin-end: 0px;--toast-button-margin-start: auto;--toast-button-margin-end: 0;--toast-close-button-start: 0;--toast-close-button-end: unset;--toast-close-button-transform: translate(-35%, -35%)}:where(html[dir="rtl"]),:where([data-sonner-toaster][dir="rtl"]){--toast-icon-margin-start: 4px;--toast-icon-margin-end: -3px;--toast-svg-margin-start: 0px;--toast-svg-margin-end: -1px;--toast-button-margin-start: 0;--toast-button-margin-end: auto;--toast-close-button-start: unset;--toast-close-button-end: 0;--toast-close-button-transform: translate(35%, -35%)}:where([data-sonner-toaster]){position:fixed;width:var(--width);font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,Noto Sans,sans-serif,Apple Color Emoji,Segoe UI Emoji,Segoe UI Symbol,Noto Color Emoji;--gray1: hsl(0, 0%, 99%);--gray2: hsl(0, 0%, 97.3%);--gray3: hsl(0, 0%, 95.1%);--gray4: hsl(0, 0%, 93%);--gray5: hsl(0, 0%, 90.9%);--gray6: hsl(0, 0%, 88.7%);--gray7: hsl(0, 0%, 85.8%);--gray8: hsl(0, 0%, 78%);--gray9: hsl(0, 0%, 56.1%);--gray10: hsl(0, 0%, 52.3%);--gray11: hsl(0, 0%, 43.5%);--gray12: hsl(0, 0%, 9%);--border-radius: 8px;box-sizing:border-box;padding:0;margin:0;list-style:none;outline:none;z-index:999999999;transition:transform .4s ease}:where([data-sonner-toaster][data-lifted="true"]){transform:translateY(-10px)}@media (hover: none) and (pointer: coarse){:where([data-sonner-toaster][data-lifted="true"]){transform:none}}:where([data-sonner-toaster][data-x-position="right"]){right:var(--offset-right)}:where([data-sonner-toaster][data-x-position="left"]){left:var(--offset-left)}:where([data-sonner-toaster][data-x-position="center"]){left:50%;transform:translate(-50%)}:where([data-sonner-toaster][data-y-position="top"]){top:var(--offset-top)}:where([data-sonner-toaster][data-y-position="bottom"]){bottom:var(--offset-bottom)}:where([data-sonner-toast]){--y: translateY(100%);--lift-amount: calc(var(--lift) * var(--gap));z-index:var(--z-index);position:absolute;opacity:0;transform:var(--y);filter:blur(0);touch-action:none;transition:transform .4s,opacity .4s,height .4s,box-shadow .2s;box-sizing:border-box;outline:none;overflow-wrap:anywhere}:where([data-sonner-toast][data-styled="true"]){padding:16px;background:var(--normal-bg);border:1px solid var(--normal-border);color:var(--normal-text);border-radius:var(--border-radius);box-shadow:0 4px 12px #0000001a;width:var(--width);font-size:13px;display:flex;align-items:center;gap:6px}:where([data-sonner-toast]:focus-visible){box-shadow:0 4px 12px #0000001a,0 0 0 2px #0003}:where([data-sonner-toast][data-y-position="top"]){top:0;--y: translateY(-100%);--lift: 1;--lift-amount: calc(1 * var(--gap))}:where([data-sonner-toast][data-y-position="bottom"]){bottom:0;--y: translateY(100%);--lift: -1;--lift-amount: calc(var(--lift) * var(--gap))}:where([data-sonner-toast]) :where([data-description]){font-weight:400;line-height:1.4;color:inherit}:where([data-sonner-toast]) :where([data-title]){font-weight:500;line-height:1.5;color:inherit}:where([data-sonner-toast]) :where([data-icon]){display:flex;height:16px;width:16px;position:relative;justify-content:flex-start;align-items:center;flex-shrink:0;margin-left:var(--toast-icon-margin-start);margin-right:var(--toast-icon-margin-end)}:where([data-sonner-toast][data-promise="true"]) :where([data-icon])>svg{opacity:0;transform:scale(.8);transform-origin:center;animation:sonner-fade-in .3s ease forwards}:where([data-sonner-toast]) :where([data-icon])>*{flex-shrink:0}:where([data-sonner-toast]) :where([data-icon]) svg{margin-left:var(--toast-svg-margin-start);margin-right:var(--toast-svg-margin-end)}:where([data-sonner-toast]) :where([data-content]){display:flex;flex-direction:column;gap:2px}[data-sonner-toast][data-styled=true] [data-button]{border-radius:4px;padding-left:8px;padding-right:8px;height:24px;font-size:12px;color:var(--normal-bg);background:var(--normal-text);margin-left:var(--toast-button-margin-start);margin-right:var(--toast-button-margin-end);border:none;cursor:pointer;outline:none;display:flex;align-items:center;flex-shrink:0;transition:opacity .4s,box-shadow .2s}:where([data-sonner-toast]) :where([data-button]):focus-visible{box-shadow:0 0 0 2px #0006}:where([data-sonner-toast]) :where([data-button]):first-of-type{margin-left:var(--toast-button-margin-start);margin-right:var(--toast-button-margin-end)}:where([data-sonner-toast]) :where([data-cancel]){color:var(--normal-text);background:rgba(0,0,0,.08)}:where([data-sonner-toast][data-theme="dark"]) :where([data-cancel]){background:rgba(255,255,255,.3)}:where([data-sonner-toast]) :where([data-close-button]){position:absolute;left:var(--toast-close-button-start);right:var(--toast-close-button-end);top:0;height:20px;width:20px;display:flex;justify-content:center;align-items:center;padding:0;color:var(--gray12);border:1px solid var(--gray4);transform:var(--toast-close-button-transform);border-radius:50%;cursor:pointer;z-index:1;transition:opacity .1s,background .2s,border-color .2s}[data-sonner-toast] [data-close-button]{background:var(--gray1)}:where([data-sonner-toast]) :where([data-close-button]):focus-visible{box-shadow:0 4px 12px #0000001a,0 0 0 2px #0003}:where([data-sonner-toast]) :where([data-disabled="true"]){cursor:not-allowed}:where([data-sonner-toast]):hover :where([data-close-button]):hover{background:var(--gray2);border-color:var(--gray5)}:where([data-sonner-toast][data-swiping="true"]):before{content:"";position:absolute;left:-50%;right:-50%;height:100%;z-index:-1}:where([data-sonner-toast][data-y-position="top"][data-swiping="true"]):before{bottom:50%;transform:scaleY(3) translateY(50%)}:where([data-sonner-toast][data-y-position="bottom"][data-swiping="true"]):before{top:50%;transform:scaleY(3) translateY(-50%)}:where([data-sonner-toast][data-swiping="false"][data-removed="true"]):before{content:"";position:absolute;inset:0;transform:scaleY(2)}:where([data-sonner-toast]):after{content:"";position:absolute;left:0;height:calc(var(--gap) + 1px);bottom:100%;width:100%}:where([data-sonner-toast][data-mounted="true"]){--y: translateY(0);opacity:1}:where([data-sonner-toast][data-expanded="false"][data-front="false"]){--scale: var(--toasts-before) * .05 + 1;--y: translateY(calc(var(--lift-amount) * var(--toasts-before))) scale(calc(-1 * var(--scale)));height:var(--front-toast-height)}:where([data-sonner-toast])>*{transition:opacity .4s}:where([data-sonner-toast][data-expanded="false"][data-front="false"][data-styled="true"])>*{opacity:0}:where([data-sonner-toast][data-visible="false"]){opacity:0;pointer-events:none}:where([data-sonner-toast][data-mounted="true"][data-expanded="true"]){--y: translateY(calc(var(--lift) * var(--offset)));height:var(--initial-height)}:where([data-sonner-toast][data-removed="true"][data-front="true"][data-swipe-out="false"]){--y: translateY(calc(var(--lift) * -100%));opacity:0}:where([data-sonner-toast][data-removed="true"][data-front="false"][data-swipe-out="false"][data-expanded="true"]){--y: translateY(calc(var(--lift) * var(--offset) + var(--lift) * -100%));opacity:0}:where([data-sonner-toast][data-removed="true"][data-front="false"][data-swipe-out="false"][data-expanded="false"]){--y: translateY(40%);opacity:0;transition:transform .5s,opacity .2s}:where([data-sonner-toast][data-removed="true"][data-front="false"]):before{height:calc(var(--initial-height) + 20%)}[data-sonner-toast][data-swiping=true]{transform:var(--y) translateY(var(--swipe-amount-y, 0px)) translate(var(--swipe-amount-x, 0px));transition:none}[data-sonner-toast][data-swiped=true]{user-select:none}[data-sonner-toast][data-swipe-out=true][data-y-position=bottom],[data-sonner-toast][data-swipe-out=true][data-y-position=top]{animation-duration:.2s;animation-timing-function:ease-out;animation-fill-mode:forwards}[data-sonner-toast][data-swipe-out=true][data-swipe-direction=left]{animation-name:swipe-out-left}[data-sonner-toast][data-swipe-out=true][data-swipe-direction=right]{animation-name:swipe-out-right}[data-sonner-toast][data-swipe-out=true][data-swipe-direction=up]{animation-name:swipe-out-up}[data-sonner-toast][data-swipe-out=true][data-swipe-direction=down]{animation-name:swipe-out-down}@keyframes swipe-out-left{0%{transform:var(--y) translate(var(--swipe-amount-x));opacity:1}to{transform:var(--y) translate(calc(var(--swipe-amount-x) - 100%));opacity:0}}@keyframes swipe-out-right{0%{transform:var(--y) translate(var(--swipe-amount-x));opacity:1}to{transform:var(--y) translate(calc(var(--swipe-amount-x) + 100%));opacity:0}}@keyframes swipe-out-up{0%{transform:var(--y) translateY(var(--swipe-amount-y));opacity:1}to{transform:var(--y) translateY(calc(var(--swipe-amount-y) - 100%));opacity:0}}@keyframes swipe-out-down{0%{transform:var(--y) translateY(var(--swipe-amount-y));opacity:1}to{transform:var(--y) translateY(calc(var(--swipe-amount-y) + 100%));opacity:0}}@media (max-width: 600px){[data-sonner-toaster]{position:fixed;right:var(--mobile-offset-right);left:var(--mobile-offset-left);width:100%}[data-sonner-toaster][dir=rtl]{left:calc(var(--mobile-offset-left) * -1)}[data-sonner-toaster] [data-sonner-toast]{left:0;right:0;width:calc(100% - var(--mobile-offset-left) * 2)}[data-sonner-toaster][data-x-position=left]{left:var(--mobile-offset-left)}[data-sonner-toaster][data-y-position=bottom]{bottom:var(--mobile-offset-bottom)}[data-sonner-toaster][data-y-position=top]{top:var(--mobile-offset-top)}[data-sonner-toaster][data-x-position=center]{left:var(--mobile-offset-left);right:var(--mobile-offset-right);transform:none}}[data-sonner-toaster][data-theme=light]{--normal-bg: #fff;--normal-border: var(--gray4);--normal-text: var(--gray12);--success-bg: hsl(143, 85%, 96%);--success-border: hsl(145, 92%, 91%);--success-text: hsl(140, 100%, 27%);--info-bg: hsl(208, 100%, 97%);--info-border: hsl(221, 91%, 91%);--info-text: hsl(210, 92%, 45%);--warning-bg: hsl(49, 100%, 97%);--warning-border: hsl(49, 91%, 91%);--warning-text: hsl(31, 92%, 45%);--error-bg: hsl(359, 100%, 97%);--error-border: hsl(359, 100%, 94%);--error-text: hsl(360, 100%, 45%)}[data-sonner-toaster][data-theme=light] [data-sonner-toast][data-invert=true]{--normal-bg: #000;--normal-border: hsl(0, 0%, 20%);--normal-text: var(--gray1)}[data-sonner-toaster][data-theme=dark] [data-sonner-toast][data-invert=true]{--normal-bg: #fff;--normal-border: var(--gray3);--normal-text: var(--gray12)}[data-sonner-toaster][data-theme=dark]{--normal-bg: #000;--normal-bg-hover: hsl(0, 0%, 12%);--normal-border: hsl(0, 0%, 20%);--normal-border-hover: hsl(0, 0%, 25%);--normal-text: var(--gray1);--success-bg: hsl(150, 100%, 6%);--success-border: hsl(147, 100%, 12%);--success-text: hsl(150, 86%, 65%);--info-bg: hsl(215, 100%, 6%);--info-border: hsl(223, 100%, 12%);--info-text: hsl(216, 87%, 65%);--warning-bg: hsl(64, 100%, 6%);--warning-border: hsl(60, 100%, 12%);--warning-text: hsl(46, 87%, 65%);--error-bg: hsl(358, 76%, 10%);--error-border: hsl(357, 89%, 16%);--error-text: hsl(358, 100%, 81%)}[data-sonner-toaster][data-theme=dark] [data-sonner-toast] [data-close-button]{background:var(--normal-bg);border-color:var(--normal-border);color:var(--normal-text)}[data-sonner-toaster][data-theme=dark] [data-sonner-toast] [data-close-button]:hover{background:var(--normal-bg-hover);border-color:var(--normal-border-hover)}[data-rich-colors=true][data-sonner-toast][data-type=success],[data-rich-colors=true][data-sonner-toast][data-type=success] [data-close-button]{background:var(--success-bg);border-color:var(--success-border);color:var(--success-text)}[data-rich-colors=true][data-sonner-toast][data-type=info],[data-rich-colors=true][data-sonner-toast][data-type=info] [data-close-button]{background:var(--info-bg);border-color:var(--info-border);color:var(--info-text)}[data-rich-colors=true][data-sonner-toast][data-type=warning],[data-rich-colors=true][data-sonner-toast][data-type=warning] [data-close-button]{background:var(--warning-bg);border-color:var(--warning-border);color:var(--warning-text)}[data-rich-colors=true][data-sonner-toast][data-type=error],[data-rich-colors=true][data-sonner-toast][data-type=error] [data-close-button]{background:var(--error-bg);border-color:var(--error-border);color:var(--error-text)}.sonner-loading-wrapper{--size: 16px;height:var(--size);width:var(--size);position:absolute;inset:0;z-index:10}.sonner-loading-wrapper[data-visible=false]{transform-origin:center;animation:sonner-fade-out .2s ease forwards}.sonner-spinner{position:relative;top:50%;left:50%;height:var(--size);width:var(--size)}.sonner-loading-bar{animation:sonner-spin 1.2s linear infinite;background:var(--gray11);border-radius:6px;height:8%;left:-10%;position:absolute;top:-3.9%;width:24%}.sonner-loading-bar:nth-child(1){animation-delay:-1.2s;transform:rotate(.0001deg) translate(146%)}.sonner-loading-bar:nth-child(2){animation-delay:-1.1s;transform:rotate(30deg) translate(146%)}.sonner-loading-bar:nth-child(3){animation-delay:-1s;transform:rotate(60deg) translate(146%)}.sonner-loading-bar:nth-child(4){animation-delay:-.9s;transform:rotate(90deg) translate(146%)}.sonner-loading-bar:nth-child(5){animation-delay:-.8s;transform:rotate(120deg) translate(146%)}.sonner-loading-bar:nth-child(6){animation-delay:-.7s;transform:rotate(150deg) translate(146%)}.sonner-loading-bar:nth-child(7){animation-delay:-.6s;transform:rotate(180deg) translate(146%)}.sonner-loading-bar:nth-child(8){animation-delay:-.5s;transform:rotate(210deg) translate(146%)}.sonner-loading-bar:nth-child(9){animation-delay:-.4s;transform:rotate(240deg) translate(146%)}.sonner-loading-bar:nth-child(10){animation-delay:-.3s;transform:rotate(270deg) translate(146%)}.sonner-loading-bar:nth-child(11){animation-delay:-.2s;transform:rotate(300deg) translate(146%)}.sonner-loading-bar:nth-child(12){animation-delay:-.1s;transform:rotate(330deg) translate(146%)}@keyframes sonner-fade-in{0%{opacity:0;transform:scale(.8)}to{opacity:1;transform:scale(1)}}@keyframes sonner-fade-out{0%{opacity:1;transform:scale(1)}to{opacity:0;transform:scale(.8)}}@keyframes sonner-spin{0%{opacity:1}to{opacity:.15}}@media (prefers-reduced-motion){[data-sonner-toast],[data-sonner-toast]>*,.sonner-loading-bar{transition:none!important;animation:none!important}}.sonner-loader{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);transform-origin:center;transition:opacity .2s,transform .2s}.sonner-loader[data-visible=false]{opacity:0;transform:scale(.8) translate(-50%,-50%)}
`);function wr(t){return t.label!==void 0}var ul=3,hl="32px",pl="16px",Ds=4e3,fl=356,ml=14,gl=20,yl=200;function Ie(...t){return t.filter(Boolean).join(" ")}function bl(t){let[e,r]=t.split("-"),n=[];return e&&n.push(e),r&&n.push(r),n}var wl=t=>{var e,r,n,s,i,a,o,c,l,u,p;let{invert:f,toast:h,unstyled:w,interacting:y,setHeights:m,visibleToasts:g,heights:T,index:x,toasts:D,expanded:S,removeToast:O,defaultRichColors:G,closeButton:I,style:U,cancelButtonStyle:j,actionButtonStyle:$,className:A="",descriptionClassName:F="",duration:L,position:M,gap:K,loadingIcon:Z,expandByDefault:ce,classNames:R,icons:Q,closeButtonAriaLabel:se="Close toast",pauseWhenPageIsHidden:B}=t,[V,H]=v.useState(null),[le,Ne]=v.useState(null),[J,en]=v.useState(!1),[jt,yr]=v.useState(!1),[Ft,tn]=v.useState(!1),[ws,wc]=v.useState(!1),[vc,vs]=v.useState(!1),[_c,rn]=v.useState(0),[Tc,_s]=v.useState(0),Bt=v.useRef(h.duration||L||Ds),Ts=v.useRef(null),st=v.useRef(null),Sc=x===0,Ic=x+1<=g,we=h.type,_t=h.dismissible!==!1,Ac=h.className||"",Ec=h.descriptionClassName||"",br=v.useMemo(()=>T.findIndex(P=>P.toastId===h.id)||0,[T,h.id]),kc=v.useMemo(()=>{var P;return(P=h.closeButton)!=null?P:I},[h.closeButton,I]),Ss=v.useMemo(()=>h.duration||L||Ds,[h.duration,L]),nn=v.useRef(0),Tt=v.useRef(0),Is=v.useRef(0),St=v.useRef(null),[xc,Rc]=M.split("-"),As=v.useMemo(()=>T.reduce((P,q,Y)=>Y>=br?P:P+q.height,0),[T,br]),Es=nl(),Dc=h.invert||f,sn=we==="loading";Tt.current=v.useMemo(()=>br*K+As,[br,As]),v.useEffect(()=>{Bt.current=Ss},[Ss]),v.useEffect(()=>{en(!0)},[]),v.useEffect(()=>{let P=st.current;if(P){let q=P.getBoundingClientRect().height;return _s(q),m(Y=>[{toastId:h.id,height:q,position:h.position},...Y]),()=>m(Y=>Y.filter(_e=>_e.toastId!==h.id))}},[m,h.id]),v.useLayoutEffect(()=>{if(!J)return;let P=st.current,q=P.style.height;P.style.height="auto";let Y=P.getBoundingClientRect().height;P.style.height=q,_s(Y),m(_e=>_e.find(Te=>Te.toastId===h.id)?_e.map(Te=>Te.toastId===h.id?{...Te,height:Y}:Te):[{toastId:h.id,height:Y,position:h.position},..._e])},[J,h.title,h.description,m,h.id]);let ze=v.useCallback(()=>{yr(!0),rn(Tt.current),m(P=>P.filter(q=>q.toastId!==h.id)),setTimeout(()=>{O(h)},yl)},[h,O,m,Tt]);v.useEffect(()=>{if(h.promise&&we==="loading"||h.duration===1/0||h.type==="loading")return;let P;return S||y||B&&Es?(()=>{if(Is.current<nn.current){let q=new Date().getTime()-nn.current;Bt.current=Bt.current-q}Is.current=new Date().getTime()})():Bt.current!==1/0&&(nn.current=new Date().getTime(),P=setTimeout(()=>{var q;(q=h.onAutoClose)==null||q.call(h,h),ze()},Bt.current)),()=>clearTimeout(P)},[S,y,h,we,B,Es,ze]),v.useEffect(()=>{h.delete&&ze()},[ze,h.delete]);function Pc(){var P,q,Y;return Q!=null&&Q.loading?v.createElement("div",{className:Ie(R==null?void 0:R.loader,(P=h==null?void 0:h.classNames)==null?void 0:P.loader,"sonner-loader"),"data-visible":we==="loading"},Q.loading):Z?v.createElement("div",{className:Ie(R==null?void 0:R.loader,(q=h==null?void 0:h.classNames)==null?void 0:q.loader,"sonner-loader"),"data-visible":we==="loading"},Z):v.createElement(Jc,{className:Ie(R==null?void 0:R.loader,(Y=h==null?void 0:h.classNames)==null?void 0:Y.loader),visible:we==="loading"})}return v.createElement("li",{tabIndex:0,ref:st,className:Ie(A,Ac,R==null?void 0:R.toast,(e=h==null?void 0:h.classNames)==null?void 0:e.toast,R==null?void 0:R.default,R==null?void 0:R[we],(r=h==null?void 0:h.classNames)==null?void 0:r[we]),"data-sonner-toast":"","data-rich-colors":(n=h.richColors)!=null?n:G,"data-styled":!(h.jsx||h.unstyled||w),"data-mounted":J,"data-promise":!!h.promise,"data-swiped":vc,"data-removed":jt,"data-visible":Ic,"data-y-position":xc,"data-x-position":Rc,"data-index":x,"data-front":Sc,"data-swiping":Ft,"data-dismissible":_t,"data-type":we,"data-invert":Dc,"data-swipe-out":ws,"data-swipe-direction":le,"data-expanded":!!(S||ce&&J),style:{"--index":x,"--toasts-before":x,"--z-index":D.length-x,"--offset":`${jt?_c:Tt.current}px`,"--initial-height":ce?"auto":`${Tc}px`,...U,...h.style},onDragEnd:()=>{tn(!1),H(null),St.current=null},onPointerDown:P=>{sn||!_t||(Ts.current=new Date,rn(Tt.current),P.target.setPointerCapture(P.pointerId),P.target.tagName!=="BUTTON"&&(tn(!0),St.current={x:P.clientX,y:P.clientY}))},onPointerUp:()=>{var P,q,Y,_e;if(ws||!_t)return;St.current=null;let Te=Number(((P=st.current)==null?void 0:P.style.getPropertyValue("--swipe-amount-x").replace("px",""))||0),Ge=Number(((q=st.current)==null?void 0:q.style.getPropertyValue("--swipe-amount-y").replace("px",""))||0),it=new Date().getTime()-((Y=Ts.current)==null?void 0:Y.getTime()),Se=V==="x"?Te:Ge,Ke=Math.abs(Se)/it;if(Math.abs(Se)>=gl||Ke>.11){rn(Tt.current),(_e=h.onDismiss)==null||_e.call(h,h),Ne(V==="x"?Te>0?"right":"left":Ge>0?"down":"up"),ze(),wc(!0),vs(!1);return}tn(!1),H(null)},onPointerMove:P=>{var q,Y,_e,Te;if(!St.current||!_t||((q=window.getSelection())==null?void 0:q.toString().length)>0)return;let Ge=P.clientY-St.current.y,it=P.clientX-St.current.x,Se=(Y=t.swipeDirections)!=null?Y:bl(M);!V&&(Math.abs(it)>1||Math.abs(Ge)>1)&&H(Math.abs(it)>Math.abs(Ge)?"x":"y");let Ke={x:0,y:0};V==="y"?(Se.includes("top")||Se.includes("bottom"))&&(Se.includes("top")&&Ge<0||Se.includes("bottom")&&Ge>0)&&(Ke.y=Ge):V==="x"&&(Se.includes("left")||Se.includes("right"))&&(Se.includes("left")&&it<0||Se.includes("right")&&it>0)&&(Ke.x=it),(Math.abs(Ke.x)>0||Math.abs(Ke.y)>0)&&vs(!0),(_e=st.current)==null||_e.style.setProperty("--swipe-amount-x",`${Ke.x}px`),(Te=st.current)==null||Te.style.setProperty("--swipe-amount-y",`${Ke.y}px`)}},kc&&!h.jsx?v.createElement("button",{"aria-label":se,"data-disabled":sn,"data-close-button":!0,onClick:sn||!_t?()=>{}:()=>{var P;ze(),(P=h.onDismiss)==null||P.call(h,h)},className:Ie(R==null?void 0:R.closeButton,(s=h==null?void 0:h.classNames)==null?void 0:s.closeButton)},(i=Q==null?void 0:Q.close)!=null?i:rl):null,h.jsx||b.isValidElement(h.title)?h.jsx?h.jsx:typeof h.title=="function"?h.title():h.title:v.createElement(v.Fragment,null,we||h.icon||h.promise?v.createElement("div",{"data-icon":"",className:Ie(R==null?void 0:R.icon,(a=h==null?void 0:h.classNames)==null?void 0:a.icon)},h.promise||h.type==="loading"&&!h.icon?h.icon||Pc():null,h.type!=="loading"?h.icon||(Q==null?void 0:Q[we])||Xc(we):null):null,v.createElement("div",{"data-content":"",className:Ie(R==null?void 0:R.content,(o=h==null?void 0:h.classNames)==null?void 0:o.content)},v.createElement("div",{"data-title":"",className:Ie(R==null?void 0:R.title,(c=h==null?void 0:h.classNames)==null?void 0:c.title)},typeof h.title=="function"?h.title():h.title),h.description?v.createElement("div",{"data-description":"",className:Ie(F,Ec,R==null?void 0:R.description,(l=h==null?void 0:h.classNames)==null?void 0:l.description)},typeof h.description=="function"?h.description():h.description):null),b.isValidElement(h.cancel)?h.cancel:h.cancel&&wr(h.cancel)?v.createElement("button",{"data-button":!0,"data-cancel":!0,style:h.cancelButtonStyle||j,onClick:P=>{var q,Y;wr(h.cancel)&&_t&&((Y=(q=h.cancel).onClick)==null||Y.call(q,P),ze())},className:Ie(R==null?void 0:R.cancelButton,(u=h==null?void 0:h.classNames)==null?void 0:u.cancelButton)},h.cancel.label):null,b.isValidElement(h.action)?h.action:h.action&&wr(h.action)?v.createElement("button",{"data-button":!0,"data-action":!0,style:h.actionButtonStyle||$,onClick:P=>{var q,Y;wr(h.action)&&((Y=(q=h.action).onClick)==null||Y.call(q,P),!P.defaultPrevented&&ze())},className:Ie(R==null?void 0:R.actionButton,(p=h==null?void 0:h.classNames)==null?void 0:p.actionButton)},h.action.label):null))};function Ps(){if(typeof window>"u"||typeof document>"u")return"ltr";let t=document.documentElement.getAttribute("dir");return t==="auto"||!t?window.getComputedStyle(document.documentElement).direction:t}function vl(t,e){let r={};return[t,e].forEach((n,s)=>{let i=s===1,a=i?"--mobile-offset":"--offset",o=i?pl:hl;function c(l){["top","right","bottom","left"].forEach(u=>{r[`${a}-${u}`]=typeof l=="number"?`${l}px`:l})}typeof n=="number"||typeof n=="string"?c(n):typeof n=="object"?["top","right","bottom","left"].forEach(l=>{n[l]===void 0?r[`${a}-${l}`]=o:r[`${a}-${l}`]=typeof n[l]=="number"?`${n[l]}px`:n[l]}):c(o)}),r}var oa=b.forwardRef(function(t,e){let{invert:r,position:n="bottom-right",hotkey:s=["altKey","KeyT"],expand:i,closeButton:a,className:o,offset:c,mobileOffset:l,theme:u="light",richColors:p,duration:f,style:h,visibleToasts:w=ul,toastOptions:y,dir:m=Ps(),gap:g=ml,loadingIcon:T,icons:x,containerAriaLabel:D="Notifications",pauseWhenPageIsHidden:S}=t,[O,G]=v.useState([]),I=v.useMemo(()=>Array.from(new Set([n].concat(O.filter(B=>B.position).map(B=>B.position)))),[O,n]),[U,j]=v.useState([]),[$,A]=v.useState(!1),[F,L]=v.useState(!1),[M,K]=v.useState(u!=="system"?u:typeof window<"u"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"),Z=v.useRef(null),ce=s.join("+").replace(/Key/g,"").replace(/Digit/g,""),R=v.useRef(null),Q=v.useRef(!1),se=v.useCallback(B=>{G(V=>{var H;return(H=V.find(le=>le.id===B.id))!=null&&H.delete||ye.dismiss(B.id),V.filter(({id:le})=>le!==B.id)})},[]);return v.useEffect(()=>ye.subscribe(B=>{if(B.dismiss){G(V=>V.map(H=>H.id===B.id?{...H,delete:!0}:H));return}setTimeout(()=>{Oc.flushSync(()=>{G(V=>{let H=V.findIndex(le=>le.id===B.id);return H!==-1?[...V.slice(0,H),{...V[H],...B},...V.slice(H+1)]:[B,...V]})})})}),[]),v.useEffect(()=>{if(u!=="system"){K(u);return}if(u==="system"&&(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?K("dark"):K("light")),typeof window>"u")return;let B=window.matchMedia("(prefers-color-scheme: dark)");try{B.addEventListener("change",({matches:V})=>{K(V?"dark":"light")})}catch{B.addListener(({matches:H})=>{try{K(H?"dark":"light")}catch(le){console.error(le)}})}},[u]),v.useEffect(()=>{O.length<=1&&A(!1)},[O]),v.useEffect(()=>{let B=V=>{var H,le;s.every(Ne=>V[Ne]||V.code===Ne)&&(A(!0),(H=Z.current)==null||H.focus()),V.code==="Escape"&&(document.activeElement===Z.current||(le=Z.current)!=null&&le.contains(document.activeElement))&&A(!1)};return document.addEventListener("keydown",B),()=>document.removeEventListener("keydown",B)},[s]),v.useEffect(()=>{if(Z.current)return()=>{R.current&&(R.current.focus({preventScroll:!0}),R.current=null,Q.current=!1)}},[Z.current]),v.createElement("section",{ref:e,"aria-label":`${D} ${ce}`,tabIndex:-1,"aria-live":"polite","aria-relevant":"additions text","aria-atomic":"false",suppressHydrationWarning:!0},I.map((B,V)=>{var H;let[le,Ne]=B.split("-");return O.length?v.createElement("ol",{key:B,dir:m==="auto"?Ps():m,tabIndex:-1,ref:Z,className:o,"data-sonner-toaster":!0,"data-theme":M,"data-y-position":le,"data-lifted":$&&O.length>1&&!i,"data-x-position":Ne,style:{"--front-toast-height":`${((H=U[0])==null?void 0:H.height)||0}px`,"--width":`${fl}px`,"--gap":`${g}px`,...h,...vl(c,l)},onBlur:J=>{Q.current&&!J.currentTarget.contains(J.relatedTarget)&&(Q.current=!1,R.current&&(R.current.focus({preventScroll:!0}),R.current=null))},onFocus:J=>{J.target instanceof HTMLElement&&J.target.dataset.dismissible==="false"||Q.current||(Q.current=!0,R.current=J.relatedTarget)},onMouseEnter:()=>A(!0),onMouseMove:()=>A(!0),onMouseLeave:()=>{F||A(!1)},onDragEnd:()=>A(!1),onPointerDown:J=>{J.target instanceof HTMLElement&&J.target.dataset.dismissible==="false"||L(!0)},onPointerUp:()=>L(!1)},O.filter(J=>!J.position&&V===0||J.position===B).map((J,en)=>{var jt,yr;return v.createElement(wl,{key:J.id,icons:x,index:en,toast:J,defaultRichColors:p,duration:(jt=y==null?void 0:y.duration)!=null?jt:f,className:y==null?void 0:y.className,descriptionClassName:y==null?void 0:y.descriptionClassName,invert:r,visibleToasts:w,closeButton:(yr=y==null?void 0:y.closeButton)!=null?yr:a,interacting:F,position:B,style:y==null?void 0:y.style,unstyled:y==null?void 0:y.unstyled,classNames:y==null?void 0:y.classNames,cancelButtonStyle:y==null?void 0:y.cancelButtonStyle,actionButtonStyle:y==null?void 0:y.actionButtonStyle,removeToast:se,toasts:O.filter(Ft=>Ft.position==J.position),heights:U.filter(Ft=>Ft.position==J.position),setHeights:j,expandByDefault:i,gap:g,loadingIcon:T,expanded:$,pauseWhenPageIsHidden:S,swipeDirections:t.swipeDirections})})):null}))});const _l=Object.freeze(Object.defineProperty({__proto__:null,Toaster:oa,toast:Ae},Symbol.toStringTag,{value:"Module"})),Tl=({...t})=>{const{theme:e="system"}=Kc();return d.jsx(oa,{theme:e,className:"toaster group",toastOptions:{classNames:{toast:"group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",description:"group-[.toast]:text-muted-foreground",actionButton:"group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",cancelButton:"group-[.toast]:bg-muted group-[.toast]:text-muted-foreground"}},...t})},Sl=1,Il=1e6;let an=0;function Al(){return an=(an+1)%Number.MAX_SAFE_INTEGER,an.toString()}const on=new Map,Cs=t=>{if(on.has(t))return;const e=setTimeout(()=>{on.delete(t),Kt({type:"REMOVE_TOAST",toastId:t})},Il);on.set(t,e)},El=(t,e)=>{switch(e.type){case"ADD_TOAST":return{...t,toasts:[e.toast,...t.toasts].slice(0,Sl)};case"UPDATE_TOAST":return{...t,toasts:t.toasts.map(r=>r.id===e.toast.id?{...r,...e.toast}:r)};case"DISMISS_TOAST":{const{toastId:r}=e;return r?Cs(r):t.toasts.forEach(n=>{Cs(n.id)}),{...t,toasts:t.toasts.map(n=>n.id===r||r===void 0?{...n,open:!1}:n)}}case"REMOVE_TOAST":return e.toastId===void 0?{...t,toasts:[]}:{...t,toasts:t.toasts.filter(r=>r.id!==e.toastId)}}},Ar=[];let Er={toasts:[]};function Kt(t){Er=El(Er,t),Ar.forEach(e=>{e(Er)})}function kl({...t}){const e=Al(),r=s=>Kt({type:"UPDATE_TOAST",toast:{...s,id:e}}),n=()=>Kt({type:"DISMISS_TOAST",toastId:e});return Kt({type:"ADD_TOAST",toast:{...t,id:e,open:!0,onOpenChange:s=>{s||n()}}}),{id:e,dismiss:n,update:r}}function xl(){const[t,e]=b.useState(Er);return b.useEffect(()=>(Ar.push(e),()=>{const r=Ar.indexOf(e);r>-1&&Ar.splice(r,1)}),[t]),{...t,toast:kl,dismiss:r=>Kt({type:"DISMISS_TOAST",toastId:r})}}const Ns=t=>typeof t=="boolean"?`${t}`:t===0?"0":t,Os=ia,Rl=(t,e)=>r=>{var n;if((e==null?void 0:e.variants)==null)return Os(t,r==null?void 0:r.class,r==null?void 0:r.className);const{variants:s,defaultVariants:i}=e,a=Object.keys(s).map(l=>{const u=r==null?void 0:r[l],p=i==null?void 0:i[l];if(u===null)return null;const f=Ns(u)||Ns(p);return s[l][f]}),o=r&&Object.entries(r).reduce((l,u)=>{let[p,f]=u;return f===void 0||(l[p]=f),l},{}),c=e==null||(n=e.compoundVariants)===null||n===void 0?void 0:n.reduce((l,u)=>{let{class:p,className:f,...h}=u;return Object.entries(h).every(w=>{let[y,m]=w;return Array.isArray(m)?m.includes({...i,...o}[y]):{...i,...o}[y]===m})?[...l,p,f]:l},[]);return Os(t,a,c,r==null?void 0:r.class,r==null?void 0:r.className)};/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Dl=t=>t.replace(/([a-z0-9])([A-Z])/g,"$1-$2").toLowerCase(),ca=(...t)=>t.filter((e,r,n)=>!!e&&e.trim()!==""&&n.indexOf(e)===r).join(" ").trim();/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */var Pl={xmlns:"http://www.w3.org/2000/svg",width:24,height:24,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:2,strokeLinecap:"round",strokeLinejoin:"round"};/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Cl=b.forwardRef(({color:t="currentColor",size:e=24,strokeWidth:r=2,absoluteStrokeWidth:n,className:s="",children:i,iconNode:a,...o},c)=>b.createElement("svg",{ref:c,...Pl,width:e,height:e,stroke:t,strokeWidth:n?Number(r)*24/Number(e):r,className:ca("lucide",s),...o},[...a.map(([l,u])=>b.createElement(l,u)),...Array.isArray(i)?i:[i]]));/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const ue=(t,e)=>{const r=b.forwardRef(({className:n,...s},i)=>b.createElement(Cl,{ref:i,iconNode:e,className:ca(`lucide-${Dl(t)}`,n),...s}));return r.displayName=`${t}`,r};/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Nl=ue("Activity",[["path",{d:"M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2",key:"169zse"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Us=ue("ArrowRight",[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"m12 5 7 7-7 7",key:"xquz4c"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Ol=ue("Bitcoin",[["path",{d:"M11.767 19.089c4.924.868 6.14-6.025 1.216-6.894m-1.216 6.894L5.86 18.047m5.908 1.042-.347 1.97m1.563-8.864c4.924.869 6.14-6.025 1.215-6.893m-1.215 6.893-3.94-.694m5.155-6.2L8.29 4.26m5.908 1.042.348-1.97M7.48 20.364l3.126-17.727",key:"yr8idg"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Ul=ue("Briefcase",[["path",{d:"M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16",key:"jecpp"}],["rect",{width:"20",height:"14",x:"2",y:"6",rx:"2",key:"i6l2r4"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Ll=ue("ChartCandlestick",[["path",{d:"M9 5v4",key:"14uxtq"}],["rect",{width:"4",height:"6",x:"7",y:"9",rx:"1",key:"f4fvz0"}],["path",{d:"M9 15v2",key:"r5rk32"}],["path",{d:"M17 3v2",key:"1l2re6"}],["rect",{width:"4",height:"8",x:"15",y:"5",rx:"1",key:"z38je5"}],["path",{d:"M17 13v3",key:"5l0wba"}],["path",{d:"M3 3v16a2 2 0 0 0 2 2h16",key:"c24i48"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Ml=ue("FlaskConical",[["path",{d:"M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2",key:"pzvekw"}],["path",{d:"M8.5 2h7",key:"csnxdl"}],["path",{d:"M7 16h10",key:"wp8him"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const jl=ue("Info",[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"M12 16v-4",key:"1dtifu"}],["path",{d:"M12 8h.01",key:"e9boi3"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Fl=ue("Lock",[["rect",{width:"18",height:"11",x:"3",y:"11",rx:"2",ry:"2",key:"1w4ew1"}],["path",{d:"M7 11V7a5 5 0 0 1 10 0v4",key:"fwvmzm"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Ls=ue("Mail",[["rect",{width:"20",height:"16",x:"2",y:"4",rx:"2",key:"18n3k1"}],["path",{d:"m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7",key:"1ocrg3"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Bl=ue("Sparkles",[["path",{d:"M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z",key:"4pj2yx"}],["path",{d:"M20 3v4",key:"1olli1"}],["path",{d:"M22 5h-4",key:"1gvqau"}],["path",{d:"M4 17v2",key:"vumght"}],["path",{d:"M5 18H3",key:"zchphs"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Vl=ue("Star",[["path",{d:"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z",key:"r04s7s"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const $l=ue("Target",[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["circle",{cx:"12",cy:"12",r:"6",key:"1vlfrh"}],["circle",{cx:"12",cy:"12",r:"2",key:"1c9p78"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const ql=ue("TriangleAlert",[["path",{d:"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",key:"wmoenq"}],["path",{d:"M12 9v4",key:"juzpu7"}],["path",{d:"M12 17h.01",key:"p32p05"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Wl=ue("Trophy",[["path",{d:"M6 9H4.5a2.5 2.5 0 0 1 0-5H6",key:"17hqa7"}],["path",{d:"M18 9h1.5a2.5 2.5 0 0 0 0-5H18",key:"lmptdp"}],["path",{d:"M4 22h16",key:"57wxv0"}],["path",{d:"M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22",key:"1nw9bq"}],["path",{d:"M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22",key:"1np0yb"}],["path",{d:"M18 2H6v7a6 6 0 0 0 12 0V2Z",key:"u46fv3"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Hl=ue("User",[["path",{d:"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2",key:"975kel"}],["circle",{cx:"12",cy:"7",r:"4",key:"17ys0d"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const la=ue("X",[["path",{d:"M18 6 6 18",key:"1bl5f8"}],["path",{d:"m6 6 12 12",key:"d8bk6v"}]]);/**
 * @license lucide-react v0.462.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const Hn=ue("Zap",[["path",{d:"M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z",key:"1xq2db"}]]),zn="-",zl=t=>{const e=Kl(t),{conflictingClassGroups:r,conflictingClassGroupModifiers:n}=t;return{getClassGroupId:a=>{const o=a.split(zn);return o[0]===""&&o.length!==1&&o.shift(),da(o,e)||Gl(a)},getConflictingClassGroupIds:(a,o)=>{const c=r[a]||[];return o&&n[a]?[...c,...n[a]]:c}}},da=(t,e)=>{var a;if(t.length===0)return e.classGroupId;const r=t[0],n=e.nextPart.get(r),s=n?da(t.slice(1),n):void 0;if(s)return s;if(e.validators.length===0)return;const i=t.join(zn);return(a=e.validators.find(({validator:o})=>o(i)))==null?void 0:a.classGroupId},Ms=/^\[(.+)\]$/,Gl=t=>{if(Ms.test(t)){const e=Ms.exec(t)[1],r=e==null?void 0:e.substring(0,e.indexOf(":"));if(r)return"arbitrary.."+r}},Kl=t=>{const{theme:e,prefix:r}=t,n={nextPart:new Map,validators:[]};return Yl(Object.entries(t.classGroups),r).forEach(([i,a])=>{Rn(a,n,i,e)}),n},Rn=(t,e,r,n)=>{t.forEach(s=>{if(typeof s=="string"){const i=s===""?e:js(e,s);i.classGroupId=r;return}if(typeof s=="function"){if(Xl(s)){Rn(s(n),e,r,n);return}e.validators.push({validator:s,classGroupId:r});return}Object.entries(s).forEach(([i,a])=>{Rn(a,js(e,i),r,n)})})},js=(t,e)=>{let r=t;return e.split(zn).forEach(n=>{r.nextPart.has(n)||r.nextPart.set(n,{nextPart:new Map,validators:[]}),r=r.nextPart.get(n)}),r},Xl=t=>t.isThemeGetter,Yl=(t,e)=>e?t.map(([r,n])=>{const s=n.map(i=>typeof i=="string"?e+i:typeof i=="object"?Object.fromEntries(Object.entries(i).map(([a,o])=>[e+a,o])):i);return[r,s]}):t,Jl=t=>{if(t<1)return{get:()=>{},set:()=>{}};let e=0,r=new Map,n=new Map;const s=(i,a)=>{r.set(i,a),e++,e>t&&(e=0,n=r,r=new Map)};return{get(i){let a=r.get(i);if(a!==void 0)return a;if((a=n.get(i))!==void 0)return s(i,a),a},set(i,a){r.has(i)?r.set(i,a):s(i,a)}}},ua="!",Zl=t=>{const{separator:e,experimentalParseClassName:r}=t,n=e.length===1,s=e[0],i=e.length,a=o=>{const c=[];let l=0,u=0,p;for(let m=0;m<o.length;m++){let g=o[m];if(l===0){if(g===s&&(n||o.slice(m,m+i)===e)){c.push(o.slice(u,m)),u=m+i;continue}if(g==="/"){p=m;continue}}g==="["?l++:g==="]"&&l--}const f=c.length===0?o:o.substring(u),h=f.startsWith(ua),w=h?f.substring(1):f,y=p&&p>u?p-u:void 0;return{modifiers:c,hasImportantModifier:h,baseClassName:w,maybePostfixModifierPosition:y}};return r?o=>r({className:o,parseClassName:a}):a},Ql=t=>{if(t.length<=1)return t;const e=[];let r=[];return t.forEach(n=>{n[0]==="["?(e.push(...r.sort(),n),r=[]):r.push(n)}),e.push(...r.sort()),e},ed=t=>({cache:Jl(t.cacheSize),parseClassName:Zl(t),...zl(t)}),td=/\s+/,rd=(t,e)=>{const{parseClassName:r,getClassGroupId:n,getConflictingClassGroupIds:s}=e,i=[],a=t.trim().split(td);let o="";for(let c=a.length-1;c>=0;c-=1){const l=a[c],{modifiers:u,hasImportantModifier:p,baseClassName:f,maybePostfixModifierPosition:h}=r(l);let w=!!h,y=n(w?f.substring(0,h):f);if(!y){if(!w){o=l+(o.length>0?" "+o:o);continue}if(y=n(f),!y){o=l+(o.length>0?" "+o:o);continue}w=!1}const m=Ql(u).join(":"),g=p?m+ua:m,T=g+y;if(i.includes(T))continue;i.push(T);const x=s(y,w);for(let D=0;D<x.length;++D){const S=x[D];i.push(g+S)}o=l+(o.length>0?" "+o:o)}return o};function nd(){let t=0,e,r,n="";for(;t<arguments.length;)(e=arguments[t++])&&(r=ha(e))&&(n&&(n+=" "),n+=r);return n}const ha=t=>{if(typeof t=="string")return t;let e,r="";for(let n=0;n<t.length;n++)t[n]&&(e=ha(t[n]))&&(r&&(r+=" "),r+=e);return r};function sd(t,...e){let r,n,s,i=a;function a(c){const l=e.reduce((u,p)=>p(u),t());return r=ed(l),n=r.cache.get,s=r.cache.set,i=o,o(c)}function o(c){const l=n(c);if(l)return l;const u=rd(c,r);return s(c,u),u}return function(){return i(nd.apply(null,arguments))}}const X=t=>{const e=r=>r[t]||[];return e.isThemeGetter=!0,e},pa=/^\[(?:([a-z-]+):)?(.+)\]$/i,id=/^\d+\/\d+$/,ad=new Set(["px","full","screen"]),od=/^(\d+(\.\d+)?)?(xs|sm|md|lg|xl)$/,cd=/\d+(%|px|r?em|[sdl]?v([hwib]|min|max)|pt|pc|in|cm|mm|cap|ch|ex|r?lh|cq(w|h|i|b|min|max))|\b(calc|min|max|clamp)\(.+\)|^0$/,ld=/^(rgba?|hsla?|hwb|(ok)?(lab|lch))\(.+\)$/,dd=/^(inset_)?-?((\d+)?\.?(\d+)[a-z]+|0)_-?((\d+)?\.?(\d+)[a-z]+|0)/,ud=/^(url|image|image-set|cross-fade|element|(repeating-)?(linear|radial|conic)-gradient)\(.+\)$/,Oe=t=>At(t)||ad.has(t)||id.test(t),Xe=t=>Ct(t,"length",wd),At=t=>!!t&&!Number.isNaN(Number(t)),cn=t=>Ct(t,"number",At),Vt=t=>!!t&&Number.isInteger(Number(t)),hd=t=>t.endsWith("%")&&At(t.slice(0,-1)),C=t=>pa.test(t),Ye=t=>od.test(t),pd=new Set(["length","size","percentage"]),fd=t=>Ct(t,pd,fa),md=t=>Ct(t,"position",fa),gd=new Set(["image","url"]),yd=t=>Ct(t,gd,_d),bd=t=>Ct(t,"",vd),$t=()=>!0,Ct=(t,e,r)=>{const n=pa.exec(t);return n?n[1]?typeof e=="string"?n[1]===e:e.has(n[1]):r(n[2]):!1},wd=t=>cd.test(t)&&!ld.test(t),fa=()=>!1,vd=t=>dd.test(t),_d=t=>ud.test(t),Td=()=>{const t=X("colors"),e=X("spacing"),r=X("blur"),n=X("brightness"),s=X("borderColor"),i=X("borderRadius"),a=X("borderSpacing"),o=X("borderWidth"),c=X("contrast"),l=X("grayscale"),u=X("hueRotate"),p=X("invert"),f=X("gap"),h=X("gradientColorStops"),w=X("gradientColorStopPositions"),y=X("inset"),m=X("margin"),g=X("opacity"),T=X("padding"),x=X("saturate"),D=X("scale"),S=X("sepia"),O=X("skew"),G=X("space"),I=X("translate"),U=()=>["auto","contain","none"],j=()=>["auto","hidden","clip","visible","scroll"],$=()=>["auto",C,e],A=()=>[C,e],F=()=>["",Oe,Xe],L=()=>["auto",At,C],M=()=>["bottom","center","left","left-bottom","left-top","right","right-bottom","right-top","top"],K=()=>["solid","dashed","dotted","double","none"],Z=()=>["normal","multiply","screen","overlay","darken","lighten","color-dodge","color-burn","hard-light","soft-light","difference","exclusion","hue","saturation","color","luminosity"],ce=()=>["start","end","center","between","around","evenly","stretch"],R=()=>["","0",C],Q=()=>["auto","avoid","all","avoid-page","page","left","right","column"],se=()=>[At,C];return{cacheSize:500,separator:":",theme:{colors:[$t],spacing:[Oe,Xe],blur:["none","",Ye,C],brightness:se(),borderColor:[t],borderRadius:["none","","full",Ye,C],borderSpacing:A(),borderWidth:F(),contrast:se(),grayscale:R(),hueRotate:se(),invert:R(),gap:A(),gradientColorStops:[t],gradientColorStopPositions:[hd,Xe],inset:$(),margin:$(),opacity:se(),padding:A(),saturate:se(),scale:se(),sepia:R(),skew:se(),space:A(),translate:A()},classGroups:{aspect:[{aspect:["auto","square","video",C]}],container:["container"],columns:[{columns:[Ye]}],"break-after":[{"break-after":Q()}],"break-before":[{"break-before":Q()}],"break-inside":[{"break-inside":["auto","avoid","avoid-page","avoid-column"]}],"box-decoration":[{"box-decoration":["slice","clone"]}],box:[{box:["border","content"]}],display:["block","inline-block","inline","flex","inline-flex","table","inline-table","table-caption","table-cell","table-column","table-column-group","table-footer-group","table-header-group","table-row-group","table-row","flow-root","grid","inline-grid","contents","list-item","hidden"],float:[{float:["right","left","none","start","end"]}],clear:[{clear:["left","right","both","none","start","end"]}],isolation:["isolate","isolation-auto"],"object-fit":[{object:["contain","cover","fill","none","scale-down"]}],"object-position":[{object:[...M(),C]}],overflow:[{overflow:j()}],"overflow-x":[{"overflow-x":j()}],"overflow-y":[{"overflow-y":j()}],overscroll:[{overscroll:U()}],"overscroll-x":[{"overscroll-x":U()}],"overscroll-y":[{"overscroll-y":U()}],position:["static","fixed","absolute","relative","sticky"],inset:[{inset:[y]}],"inset-x":[{"inset-x":[y]}],"inset-y":[{"inset-y":[y]}],start:[{start:[y]}],end:[{end:[y]}],top:[{top:[y]}],right:[{right:[y]}],bottom:[{bottom:[y]}],left:[{left:[y]}],visibility:["visible","invisible","collapse"],z:[{z:["auto",Vt,C]}],basis:[{basis:$()}],"flex-direction":[{flex:["row","row-reverse","col","col-reverse"]}],"flex-wrap":[{flex:["wrap","wrap-reverse","nowrap"]}],flex:[{flex:["1","auto","initial","none",C]}],grow:[{grow:R()}],shrink:[{shrink:R()}],order:[{order:["first","last","none",Vt,C]}],"grid-cols":[{"grid-cols":[$t]}],"col-start-end":[{col:["auto",{span:["full",Vt,C]},C]}],"col-start":[{"col-start":L()}],"col-end":[{"col-end":L()}],"grid-rows":[{"grid-rows":[$t]}],"row-start-end":[{row:["auto",{span:[Vt,C]},C]}],"row-start":[{"row-start":L()}],"row-end":[{"row-end":L()}],"grid-flow":[{"grid-flow":["row","col","dense","row-dense","col-dense"]}],"auto-cols":[{"auto-cols":["auto","min","max","fr",C]}],"auto-rows":[{"auto-rows":["auto","min","max","fr",C]}],gap:[{gap:[f]}],"gap-x":[{"gap-x":[f]}],"gap-y":[{"gap-y":[f]}],"justify-content":[{justify:["normal",...ce()]}],"justify-items":[{"justify-items":["start","end","center","stretch"]}],"justify-self":[{"justify-self":["auto","start","end","center","stretch"]}],"align-content":[{content:["normal",...ce(),"baseline"]}],"align-items":[{items:["start","end","center","baseline","stretch"]}],"align-self":[{self:["auto","start","end","center","stretch","baseline"]}],"place-content":[{"place-content":[...ce(),"baseline"]}],"place-items":[{"place-items":["start","end","center","baseline","stretch"]}],"place-self":[{"place-self":["auto","start","end","center","stretch"]}],p:[{p:[T]}],px:[{px:[T]}],py:[{py:[T]}],ps:[{ps:[T]}],pe:[{pe:[T]}],pt:[{pt:[T]}],pr:[{pr:[T]}],pb:[{pb:[T]}],pl:[{pl:[T]}],m:[{m:[m]}],mx:[{mx:[m]}],my:[{my:[m]}],ms:[{ms:[m]}],me:[{me:[m]}],mt:[{mt:[m]}],mr:[{mr:[m]}],mb:[{mb:[m]}],ml:[{ml:[m]}],"space-x":[{"space-x":[G]}],"space-x-reverse":["space-x-reverse"],"space-y":[{"space-y":[G]}],"space-y-reverse":["space-y-reverse"],w:[{w:["auto","min","max","fit","svw","lvw","dvw",C,e]}],"min-w":[{"min-w":[C,e,"min","max","fit"]}],"max-w":[{"max-w":[C,e,"none","full","min","max","fit","prose",{screen:[Ye]},Ye]}],h:[{h:[C,e,"auto","min","max","fit","svh","lvh","dvh"]}],"min-h":[{"min-h":[C,e,"min","max","fit","svh","lvh","dvh"]}],"max-h":[{"max-h":[C,e,"min","max","fit","svh","lvh","dvh"]}],size:[{size:[C,e,"auto","min","max","fit"]}],"font-size":[{text:["base",Ye,Xe]}],"font-smoothing":["antialiased","subpixel-antialiased"],"font-style":["italic","not-italic"],"font-weight":[{font:["thin","extralight","light","normal","medium","semibold","bold","extrabold","black",cn]}],"font-family":[{font:[$t]}],"fvn-normal":["normal-nums"],"fvn-ordinal":["ordinal"],"fvn-slashed-zero":["slashed-zero"],"fvn-figure":["lining-nums","oldstyle-nums"],"fvn-spacing":["proportional-nums","tabular-nums"],"fvn-fraction":["diagonal-fractions","stacked-fractions"],tracking:[{tracking:["tighter","tight","normal","wide","wider","widest",C]}],"line-clamp":[{"line-clamp":["none",At,cn]}],leading:[{leading:["none","tight","snug","normal","relaxed","loose",Oe,C]}],"list-image":[{"list-image":["none",C]}],"list-style-type":[{list:["none","disc","decimal",C]}],"list-style-position":[{list:["inside","outside"]}],"placeholder-color":[{placeholder:[t]}],"placeholder-opacity":[{"placeholder-opacity":[g]}],"text-alignment":[{text:["left","center","right","justify","start","end"]}],"text-color":[{text:[t]}],"text-opacity":[{"text-opacity":[g]}],"text-decoration":["underline","overline","line-through","no-underline"],"text-decoration-style":[{decoration:[...K(),"wavy"]}],"text-decoration-thickness":[{decoration:["auto","from-font",Oe,Xe]}],"underline-offset":[{"underline-offset":["auto",Oe,C]}],"text-decoration-color":[{decoration:[t]}],"text-transform":["uppercase","lowercase","capitalize","normal-case"],"text-overflow":["truncate","text-ellipsis","text-clip"],"text-wrap":[{text:["wrap","nowrap","balance","pretty"]}],indent:[{indent:A()}],"vertical-align":[{align:["baseline","top","middle","bottom","text-top","text-bottom","sub","super",C]}],whitespace:[{whitespace:["normal","nowrap","pre","pre-line","pre-wrap","break-spaces"]}],break:[{break:["normal","words","all","keep"]}],hyphens:[{hyphens:["none","manual","auto"]}],content:[{content:["none",C]}],"bg-attachment":[{bg:["fixed","local","scroll"]}],"bg-clip":[{"bg-clip":["border","padding","content","text"]}],"bg-opacity":[{"bg-opacity":[g]}],"bg-origin":[{"bg-origin":["border","padding","content"]}],"bg-position":[{bg:[...M(),md]}],"bg-repeat":[{bg:["no-repeat",{repeat:["","x","y","round","space"]}]}],"bg-size":[{bg:["auto","cover","contain",fd]}],"bg-image":[{bg:["none",{"gradient-to":["t","tr","r","br","b","bl","l","tl"]},yd]}],"bg-color":[{bg:[t]}],"gradient-from-pos":[{from:[w]}],"gradient-via-pos":[{via:[w]}],"gradient-to-pos":[{to:[w]}],"gradient-from":[{from:[h]}],"gradient-via":[{via:[h]}],"gradient-to":[{to:[h]}],rounded:[{rounded:[i]}],"rounded-s":[{"rounded-s":[i]}],"rounded-e":[{"rounded-e":[i]}],"rounded-t":[{"rounded-t":[i]}],"rounded-r":[{"rounded-r":[i]}],"rounded-b":[{"rounded-b":[i]}],"rounded-l":[{"rounded-l":[i]}],"rounded-ss":[{"rounded-ss":[i]}],"rounded-se":[{"rounded-se":[i]}],"rounded-ee":[{"rounded-ee":[i]}],"rounded-es":[{"rounded-es":[i]}],"rounded-tl":[{"rounded-tl":[i]}],"rounded-tr":[{"rounded-tr":[i]}],"rounded-br":[{"rounded-br":[i]}],"rounded-bl":[{"rounded-bl":[i]}],"border-w":[{border:[o]}],"border-w-x":[{"border-x":[o]}],"border-w-y":[{"border-y":[o]}],"border-w-s":[{"border-s":[o]}],"border-w-e":[{"border-e":[o]}],"border-w-t":[{"border-t":[o]}],"border-w-r":[{"border-r":[o]}],"border-w-b":[{"border-b":[o]}],"border-w-l":[{"border-l":[o]}],"border-opacity":[{"border-opacity":[g]}],"border-style":[{border:[...K(),"hidden"]}],"divide-x":[{"divide-x":[o]}],"divide-x-reverse":["divide-x-reverse"],"divide-y":[{"divide-y":[o]}],"divide-y-reverse":["divide-y-reverse"],"divide-opacity":[{"divide-opacity":[g]}],"divide-style":[{divide:K()}],"border-color":[{border:[s]}],"border-color-x":[{"border-x":[s]}],"border-color-y":[{"border-y":[s]}],"border-color-s":[{"border-s":[s]}],"border-color-e":[{"border-e":[s]}],"border-color-t":[{"border-t":[s]}],"border-color-r":[{"border-r":[s]}],"border-color-b":[{"border-b":[s]}],"border-color-l":[{"border-l":[s]}],"divide-color":[{divide:[s]}],"outline-style":[{outline:["",...K()]}],"outline-offset":[{"outline-offset":[Oe,C]}],"outline-w":[{outline:[Oe,Xe]}],"outline-color":[{outline:[t]}],"ring-w":[{ring:F()}],"ring-w-inset":["ring-inset"],"ring-color":[{ring:[t]}],"ring-opacity":[{"ring-opacity":[g]}],"ring-offset-w":[{"ring-offset":[Oe,Xe]}],"ring-offset-color":[{"ring-offset":[t]}],shadow:[{shadow:["","inner","none",Ye,bd]}],"shadow-color":[{shadow:[$t]}],opacity:[{opacity:[g]}],"mix-blend":[{"mix-blend":[...Z(),"plus-lighter","plus-darker"]}],"bg-blend":[{"bg-blend":Z()}],filter:[{filter:["","none"]}],blur:[{blur:[r]}],brightness:[{brightness:[n]}],contrast:[{contrast:[c]}],"drop-shadow":[{"drop-shadow":["","none",Ye,C]}],grayscale:[{grayscale:[l]}],"hue-rotate":[{"hue-rotate":[u]}],invert:[{invert:[p]}],saturate:[{saturate:[x]}],sepia:[{sepia:[S]}],"backdrop-filter":[{"backdrop-filter":["","none"]}],"backdrop-blur":[{"backdrop-blur":[r]}],"backdrop-brightness":[{"backdrop-brightness":[n]}],"backdrop-contrast":[{"backdrop-contrast":[c]}],"backdrop-grayscale":[{"backdrop-grayscale":[l]}],"backdrop-hue-rotate":[{"backdrop-hue-rotate":[u]}],"backdrop-invert":[{"backdrop-invert":[p]}],"backdrop-opacity":[{"backdrop-opacity":[g]}],"backdrop-saturate":[{"backdrop-saturate":[x]}],"backdrop-sepia":[{"backdrop-sepia":[S]}],"border-collapse":[{border:["collapse","separate"]}],"border-spacing":[{"border-spacing":[a]}],"border-spacing-x":[{"border-spacing-x":[a]}],"border-spacing-y":[{"border-spacing-y":[a]}],"table-layout":[{table:["auto","fixed"]}],caption:[{caption:["top","bottom"]}],transition:[{transition:["none","all","","colors","opacity","shadow","transform",C]}],duration:[{duration:se()}],ease:[{ease:["linear","in","out","in-out",C]}],delay:[{delay:se()}],animate:[{animate:["none","spin","ping","pulse","bounce",C]}],transform:[{transform:["","gpu","none"]}],scale:[{scale:[D]}],"scale-x":[{"scale-x":[D]}],"scale-y":[{"scale-y":[D]}],rotate:[{rotate:[Vt,C]}],"translate-x":[{"translate-x":[I]}],"translate-y":[{"translate-y":[I]}],"skew-x":[{"skew-x":[O]}],"skew-y":[{"skew-y":[O]}],"transform-origin":[{origin:["center","top","top-right","right","bottom-right","bottom","bottom-left","left","top-left",C]}],accent:[{accent:["auto",t]}],appearance:[{appearance:["none","auto"]}],cursor:[{cursor:["auto","default","pointer","wait","text","move","help","not-allowed","none","context-menu","progress","cell","crosshair","vertical-text","alias","copy","no-drop","grab","grabbing","all-scroll","col-resize","row-resize","n-resize","e-resize","s-resize","w-resize","ne-resize","nw-resize","se-resize","sw-resize","ew-resize","ns-resize","nesw-resize","nwse-resize","zoom-in","zoom-out",C]}],"caret-color":[{caret:[t]}],"pointer-events":[{"pointer-events":["none","auto"]}],resize:[{resize:["none","y","x",""]}],"scroll-behavior":[{scroll:["auto","smooth"]}],"scroll-m":[{"scroll-m":A()}],"scroll-mx":[{"scroll-mx":A()}],"scroll-my":[{"scroll-my":A()}],"scroll-ms":[{"scroll-ms":A()}],"scroll-me":[{"scroll-me":A()}],"scroll-mt":[{"scroll-mt":A()}],"scroll-mr":[{"scroll-mr":A()}],"scroll-mb":[{"scroll-mb":A()}],"scroll-ml":[{"scroll-ml":A()}],"scroll-p":[{"scroll-p":A()}],"scroll-px":[{"scroll-px":A()}],"scroll-py":[{"scroll-py":A()}],"scroll-ps":[{"scroll-ps":A()}],"scroll-pe":[{"scroll-pe":A()}],"scroll-pt":[{"scroll-pt":A()}],"scroll-pr":[{"scroll-pr":A()}],"scroll-pb":[{"scroll-pb":A()}],"scroll-pl":[{"scroll-pl":A()}],"snap-align":[{snap:["start","end","center","align-none"]}],"snap-stop":[{snap:["normal","always"]}],"snap-type":[{snap:["none","x","y","both"]}],"snap-strictness":[{snap:["mandatory","proximity"]}],touch:[{touch:["auto","none","manipulation"]}],"touch-x":[{"touch-pan":["x","left","right"]}],"touch-y":[{"touch-pan":["y","up","down"]}],"touch-pz":["touch-pinch-zoom"],select:[{select:["none","text","all","auto"]}],"will-change":[{"will-change":["auto","scroll","contents","transform",C]}],fill:[{fill:[t,"none"]}],"stroke-w":[{stroke:[Oe,Xe,cn]}],stroke:[{stroke:[t,"none"]}],sr:["sr-only","not-sr-only"],"forced-color-adjust":[{"forced-color-adjust":["auto","none"]}]},conflictingClassGroups:{overflow:["overflow-x","overflow-y"],overscroll:["overscroll-x","overscroll-y"],inset:["inset-x","inset-y","start","end","top","right","bottom","left"],"inset-x":["right","left"],"inset-y":["top","bottom"],flex:["basis","grow","shrink"],gap:["gap-x","gap-y"],p:["px","py","ps","pe","pt","pr","pb","pl"],px:["pr","pl"],py:["pt","pb"],m:["mx","my","ms","me","mt","mr","mb","ml"],mx:["mr","ml"],my:["mt","mb"],size:["w","h"],"font-size":["leading"],"fvn-normal":["fvn-ordinal","fvn-slashed-zero","fvn-figure","fvn-spacing","fvn-fraction"],"fvn-ordinal":["fvn-normal"],"fvn-slashed-zero":["fvn-normal"],"fvn-figure":["fvn-normal"],"fvn-spacing":["fvn-normal"],"fvn-fraction":["fvn-normal"],"line-clamp":["display","overflow"],rounded:["rounded-s","rounded-e","rounded-t","rounded-r","rounded-b","rounded-l","rounded-ss","rounded-se","rounded-ee","rounded-es","rounded-tl","rounded-tr","rounded-br","rounded-bl"],"rounded-s":["rounded-ss","rounded-es"],"rounded-e":["rounded-se","rounded-ee"],"rounded-t":["rounded-tl","rounded-tr"],"rounded-r":["rounded-tr","rounded-br"],"rounded-b":["rounded-br","rounded-bl"],"rounded-l":["rounded-tl","rounded-bl"],"border-spacing":["border-spacing-x","border-spacing-y"],"border-w":["border-w-s","border-w-e","border-w-t","border-w-r","border-w-b","border-w-l"],"border-w-x":["border-w-r","border-w-l"],"border-w-y":["border-w-t","border-w-b"],"border-color":["border-color-s","border-color-e","border-color-t","border-color-r","border-color-b","border-color-l"],"border-color-x":["border-color-r","border-color-l"],"border-color-y":["border-color-t","border-color-b"],"scroll-m":["scroll-mx","scroll-my","scroll-ms","scroll-me","scroll-mt","scroll-mr","scroll-mb","scroll-ml"],"scroll-mx":["scroll-mr","scroll-ml"],"scroll-my":["scroll-mt","scroll-mb"],"scroll-p":["scroll-px","scroll-py","scroll-ps","scroll-pe","scroll-pt","scroll-pr","scroll-pb","scroll-pl"],"scroll-px":["scroll-pr","scroll-pl"],"scroll-py":["scroll-pt","scroll-pb"],touch:["touch-x","touch-y","touch-pz"],"touch-x":["touch"],"touch-y":["touch"],"touch-pz":["touch"]},conflictingClassGroupModifiers:{"font-size":["leading"]}}},Sd=sd(Td);function gt(...t){return Sd(ia(t))}const Id=jc,ma=b.forwardRef(({className:t,...e},r)=>d.jsx(Zi,{ref:r,className:gt("fixed top-0 z-[100] flex max-h-screen w-full flex-col-reverse p-4 sm:bottom-0 sm:right-0 sm:top-auto sm:flex-col md:max-w-[420px]",t),...e}));ma.displayName=Zi.displayName;const Ad=Rl("group pointer-events-auto relative flex w-full items-center justify-between space-x-4 overflow-hidden rounded-md border p-6 pr-8 shadow-lg transition-all data-[swipe=cancel]:translate-x-0 data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)] data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=move]:transition-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[swipe=end]:animate-out data-[state=closed]:fade-out-80 data-[state=closed]:slide-out-to-right-full data-[state=open]:slide-in-from-top-full data-[state=open]:sm:slide-in-from-bottom-full",{variants:{variant:{default:"border bg-background text-foreground",destructive:"destructive group border-destructive bg-destructive text-destructive-foreground"}},defaultVariants:{variant:"default"}}),ga=b.forwardRef(({className:t,variant:e,...r},n)=>d.jsx(Qi,{ref:n,className:gt(Ad({variant:e}),t),...r}));ga.displayName=Qi.displayName;const Ed=b.forwardRef(({className:t,...e},r)=>d.jsx(ea,{ref:r,className:gt("inline-flex h-8 shrink-0 items-center justify-center rounded-md border bg-transparent px-3 text-sm font-medium ring-offset-background transition-colors group-[.destructive]:border-muted/40 hover:bg-secondary group-[.destructive]:hover:border-destructive/30 group-[.destructive]:hover:bg-destructive group-[.destructive]:hover:text-destructive-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 group-[.destructive]:focus:ring-destructive disabled:pointer-events-none disabled:opacity-50",t),...e}));Ed.displayName=ea.displayName;const ya=b.forwardRef(({className:t,...e},r)=>d.jsx(ta,{ref:r,className:gt("absolute right-2 top-2 rounded-md p-1 text-foreground/50 opacity-0 transition-opacity group-hover:opacity-100 group-[.destructive]:text-red-300 hover:text-foreground group-[.destructive]:hover:text-red-50 focus:opacity-100 focus:outline-none focus:ring-2 group-[.destructive]:focus:ring-red-400 group-[.destructive]:focus:ring-offset-red-600",t),"toast-close":"",...e,children:d.jsx(la,{className:"h-4 w-4"})}));ya.displayName=ta.displayName;const ba=b.forwardRef(({className:t,...e},r)=>d.jsx(ra,{ref:r,className:gt("text-sm font-semibold",t),...e}));ba.displayName=ra.displayName;const wa=b.forwardRef(({className:t,...e},r)=>d.jsx(na,{ref:r,className:gt("text-sm opacity-90",t),...e}));wa.displayName=na.displayName;function kd(){const{toasts:t}=xl();return d.jsxs(Id,{children:[t.map(function({id:e,title:r,description:n,action:s,...i}){return d.jsxs(ga,{...i,children:[d.jsxs("div",{className:"grid gap-1",children:[r&&d.jsx(ba,{children:r}),n&&d.jsx(wa,{children:n})]}),s,d.jsx(ya,{})]},e)}),d.jsx(ma,{})]})}const xd=Fc,Ab=Bc,Eb=Vc,Rd=b.forwardRef(({className:t,sideOffset:e=4,...r},n)=>d.jsx(sa,{ref:n,sideOffset:e,className:gt("z-50 overflow-hidden rounded-md border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",t),...r}));Rd.displayName=sa.displayName;const Dd="https://wfqgedgfwyfnqporblww.supabase.co",Pd="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndmcWdlZGdmd3lmbnFwb3JibHd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5NzAxMjIsImV4cCI6MjA4OTU0NjEyMn0.763HUnZTSp9wR1tgnGXGVCsbmtqYF46mIQaHzQOeOtU",E=$c(Dd,Pd,{auth:{storage:localStorage,persistSession:!0,autoRefreshToken:!0}}),Fs=t=>{let e;const r=new Set,n=(l,u)=>{const p=typeof l=="function"?l(e):l;if(!Object.is(p,e)){const f=e;e=u??(typeof p!="object"||p===null)?p:Object.assign({},e,p),r.forEach(h=>h(e,f))}},s=()=>e,o={setState:n,getState:s,getInitialState:()=>c,subscribe:l=>(r.add(l),()=>r.delete(l))},c=e=t(n,s,o);return o},Cd=t=>t?Fs(t):Fs,Nd=t=>t;function Od(t,e=Nd){const r=v.useSyncExternalStore(t.subscribe,v.useCallback(()=>e(t.getState()),[t,e]),v.useCallback(()=>e(t.getInitialState()),[t,e]));return v.useDebugValue(r),r}const Ud=t=>{const e=Cd(t),r=n=>Od(e,n);return Object.assign(r,e),r},va=t=>Ud;function Ld(t,e){let r;try{r=t()}catch{return}return{getItem:s=>{var i;const a=c=>c===null?null:JSON.parse(c,void 0),o=(i=r.getItem(s))!=null?i:null;return o instanceof Promise?o.then(a):a(o)},setItem:(s,i)=>r.setItem(s,JSON.stringify(i,void 0)),removeItem:s=>r.removeItem(s)}}const Dn=t=>e=>{try{const r=t(e);return r instanceof Promise?r:{then(n){return Dn(n)(r)},catch(n){return this}}}catch(r){return{then(n){return this},catch(n){return Dn(n)(r)}}}},Md=(t,e)=>(r,n,s)=>{let i={storage:Ld(()=>window.localStorage),partialize:m=>m,version:0,merge:(m,g)=>({...g,...m}),...e},a=!1,o=0;const c=new Set,l=new Set;let u=i.storage;if(!u)return t((...m)=>{console.warn(`[zustand persist middleware] Unable to update item '${i.name}', the given storage is currently unavailable.`),r(...m)},n,s);const p=()=>{const m=i.partialize({...n()});return u.setItem(i.name,{state:m,version:i.version})},f=s.setState;s.setState=(m,g)=>(f(m,g),p());const h=t((...m)=>(r(...m),p()),n,s);s.getInitialState=()=>h;let w;const y=()=>{var m,g;if(!u)return;const T=++o;a=!1,c.forEach(D=>{var S;return D((S=n())!=null?S:h)});const x=((g=i.onRehydrateStorage)==null?void 0:g.call(i,(m=n())!=null?m:h))||void 0;return Dn(u.getItem.bind(u))(i.name).then(D=>{if(D)if(typeof D.version=="number"&&D.version!==i.version){if(i.migrate){const S=i.migrate(D.state,D.version);return S instanceof Promise?S.then(O=>[!0,O]):[!0,S]}console.error("State loaded from storage couldn't be migrated since no migrate function was provided")}else return[!1,D.state];return[!1,void 0]}).then(D=>{var S;if(T!==o)return;const[O,G]=D;if(w=i.merge(G,(S=n())!=null?S:h),r(w,!0),O)return p()}).then(()=>{T===o&&(x==null||x(n(),void 0),w=n(),a=!0,l.forEach(D=>D(w)))}).catch(D=>{T===o&&(x==null||x(void 0,D))})};return s.persist={setOptions:m=>{i={...i,...m},m.storage&&(u=m.storage)},clearStorage:()=>{u==null||u.removeItem(i.name)},getOptions:()=>i,rehydrate:()=>y(),hasHydrated:()=>a,onHydrate:m=>(c.add(m),()=>{c.delete(m)}),onFinishHydration:m=>(l.add(m),()=>{l.delete(m)})},i.skipHydration||y(),w||h},_a=Md;async function vr(){var e;const{data:t}=await E.auth.getUser();return((e=t.user)==null?void 0:e.id)??null}const Gn=va()(_a((t,e)=>({balance:1e6,initialBalance:1e6,positions:[],trades:[],selectedSymbol:"NIFTY 50",selectedTimeframe:"1D",watchlist:[],watchlistLoaded:!1,currentChartPrice:0,marketRegion:"IN",setSelectedSymbol:r=>t({selectedSymbol:r,currentChartPrice:0}),setSelectedTimeframe:r=>t({selectedTimeframe:r}),setMarketRegion:r=>t({marketRegion:r}),loadWatchlistFromDB:async()=>{try{const{data:r,error:n}=await E.from("watchlist_stocks").select("*").eq("is_active",!0).order("symbol");if(n)throw n;if(r){const s=r.map(i=>({symbol:i.symbol,name:i.name,price:0,change:0,changePercent:0,volume:"—",type:i.stock_type,yahooSymbol:i.yahoo_symbol}));t({watchlist:s,watchlistLoaded:!0})}}catch(r){console.error("Failed to load watchlist from DB:",r)}},loadUserWatchlist:async()=>{try{const r=await vr();if(!r)return;const{data:n,error:s}=await E.from("user_watchlist").select("symbol, sort_order").eq("user_id",r).order("sort_order",{ascending:!0}).order("added_at",{ascending:!0});if(s)throw s;if(!n||n.length===0){t({watchlist:[],watchlistLoaded:!0});return}const i=n.map(u=>u.symbol),{data:a,error:o}=await E.from("watchlist_stocks").select("*").in("symbol",i).eq("is_active",!0);if(o)throw o;const c=new Map((a||[]).map(u=>[u.symbol,u])),l=i.map(u=>c.get(u)).filter(Boolean).map(u=>({symbol:u.symbol,name:u.name,price:0,change:0,changePercent:0,volume:"—",type:u.stock_type,yahooSymbol:u.yahoo_symbol}));t({watchlist:l,watchlistLoaded:!0})}catch(r){console.error("Failed to load user watchlist:",r)}},loadFromDB:async()=>{try{const r=await vr();if(!r)return;const{data:n}=await E.from("portfolio_balance").select("*").eq("market","stock").eq("user_id",r).single();n&&t({balance:Number(n.balance),initialBalance:Number(n.initial_balance)});const{data:s}=await E.from("paper_positions").select("*").eq("market","stock").eq("user_id",r);s&&t({positions:s.map(a=>({id:a.id,symbol:a.symbol,side:a.side,entryPrice:Number(a.entry_price),quantity:Number(a.quantity),currentPrice:Number(a.current_price)>0?Number(a.current_price):Number(a.entry_price),timestamp:new Date(a.created_at).getTime()}))});const{data:i}=await E.from("paper_trades").select("*").eq("market","stock").eq("user_id",r).order("created_at",{ascending:!1});i&&t({trades:i.map(a=>({id:a.id,symbol:a.symbol,side:a.side,price:Number(a.price),quantity:Number(a.quantity),total:Number(a.total),timestamp:new Date(a.created_at).getTime(),pnl:a.pnl===null?void 0:Number(a.pnl)}))})}catch(r){console.error("Failed to load from DB:",r)}},updatePrice:(r,n,s)=>{const i=e(),a={watchlist:i.watchlist.map(o=>o.symbol===r?{...o,price:n,change:n-s,changePercent:s?(n-s)/s*100:0}:o),positions:i.positions.map(o=>o.symbol===r?{...o,currentPrice:n}:o)};r===i.selectedSymbol&&(a.currentChartPrice=n),t(a)},executeTrade:async(r,n,s,i)=>{const a=await vr();if(!a)return!1;const o=s*i,c=e();if(n==="buy"&&o>c.balance)return!1;const l={id:crypto.randomUUID(),symbol:r,side:n,price:s,quantity:i,total:o,timestamp:Date.now()};if(n==="buy"){const u={id:crypto.randomUUID(),symbol:r,side:"long",entryPrice:s,quantity:i,currentPrice:s,timestamp:Date.now()},p=c.balance-o;t({balance:p,positions:[...c.positions,u],trades:[l,...c.trades]});const h=(await Promise.all([E.from("paper_trades").insert({id:l.id,symbol:r,side:n,price:s,quantity:i,total:o,market:"stock",currency:"INR",user_id:a}),E.from("paper_positions").insert({id:u.id,symbol:r,side:"long",entry_price:s,quantity:i,current_price:s,market:"stock",currency:"INR",user_id:a}),E.from("portfolio_balance").update({balance:p,updated_at:new Date().toISOString()}).eq("market","stock").eq("user_id",a)])).find(w=>w.error);if(h!=null&&h.error)throw h.error;return await e().loadFromDB(),!0}else{const u=c.positions.find(y=>y.symbol===r);if(!u||i>u.quantity)return!1;const p=s*i,f=(s-u.entryPrice)*i;l.pnl=f,l.total=p;const h=u.quantity-i,w=c.balance+p;if(h<=0){t({balance:w,positions:c.positions.filter(g=>g.id!==u.id),trades:[l,...c.trades]});const m=(await Promise.all([E.from("paper_trades").insert({id:l.id,symbol:r,side:n,price:s,quantity:i,total:p,pnl:f,market:"stock",currency:"INR",user_id:a}),E.from("paper_positions").delete().eq("id",u.id),E.from("portfolio_balance").update({balance:w,updated_at:new Date().toISOString()}).eq("market","stock").eq("user_id",a)])).find(g=>g.error);if(m!=null&&m.error)throw m.error}else{t({balance:w,positions:c.positions.map(g=>g.id===u.id?{...g,quantity:h}:g),trades:[l,...c.trades]});const m=(await Promise.all([E.from("paper_trades").insert({id:l.id,symbol:r,side:n,price:s,quantity:i,total:p,pnl:f,market:"stock",currency:"INR",user_id:a}),E.from("paper_positions").update({quantity:h}).eq("id",u.id),E.from("portfolio_balance").update({balance:w,updated_at:new Date().toISOString()}).eq("market","stock").eq("user_id",a)])).find(g=>g.error);if(m!=null&&m.error)throw m.error}return await e().loadFromDB(),!0}},closePosition:async r=>{const n=await vr();if(!n)return!1;const s=e(),i=s.positions.find(p=>p.id===r);if(!i)return!1;const a=(i.currentPrice-i.entryPrice)*i.quantity,o={id:crypto.randomUUID(),symbol:i.symbol,side:"sell",price:i.currentPrice,quantity:i.quantity,total:i.currentPrice*i.quantity,timestamp:Date.now(),pnl:a},c=s.balance+o.total;t({balance:c,positions:s.positions.filter(p=>p.id!==r),trades:[o,...s.trades]});const u=(await Promise.all([E.from("paper_trades").insert({id:o.id,symbol:i.symbol,side:"sell",price:i.currentPrice,quantity:i.quantity,total:o.total,pnl:a,market:"stock",currency:"INR",user_id:n}),E.from("paper_positions").delete().eq("id",r),E.from("portfolio_balance").update({balance:c,updated_at:new Date().toISOString()}).eq("market","stock").eq("user_id",n)])).find(p=>p.error);if(u!=null&&u.error)throw u.error;return await e().loadFromDB(),!0}}),{name:"trading-store",partialize:t=>({balance:t.balance,initialBalance:t.initialBalance,positions:t.positions,trades:t.trades,selectedSymbol:t.selectedSymbol,selectedTimeframe:t.selectedTimeframe,watchlist:t.watchlist,watchlistLoaded:t.watchlistLoaded,marketRegion:t.marketRegion})}));let at=null,ln=0;const jd=6e4,Fd=[{url:"https://open.er-api.com/v6/latest/USD",parse:t=>{var e;return(e=t==null?void 0:t.rates)==null?void 0:e.INR}},{url:"https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",parse:t=>{var e;return(e=t==null?void 0:t.usd)==null?void 0:e.inr}},{url:"https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=inr",parse:t=>{var e;return(e=t==null?void 0:t.tether)==null?void 0:e.inr}},{url:"https://api.binance.com/api/v3/ticker/price?symbol=USDTINR",parse:t=>parseFloat(t.price)}];async function Ta(){if(at&&Date.now()-ln<jd)return at;for(const t of Fd)try{const e=new AbortController,r=setTimeout(()=>e.abort(),4e3),n=await fetch(t.url,{signal:e.signal});if(clearTimeout(r),n.ok){const s=await n.json(),i=t.parse(s);if(i&&i>50&&i<200)return at=i,ln=Date.now(),at}}catch{}return at=at||85.5,ln=Date.now(),at}let qt=null;const _r=new Set;function Bd(t){return _r.add(t),qt||(qt=setInterval(async()=>{const e=await Ta();_r.forEach(r=>r(e))},6e4)),()=>{_r.delete(t),_r.size===0&&qt&&(clearInterval(qt),qt=null)}}function kb(t){return"₹"+t.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}const xb=[{symbol:"BTCUSDT",label:"BTC/USDT",baseAsset:"BTC",quoteAsset:"USDT"},{symbol:"ETHUSDT",label:"ETH/USDT",baseAsset:"ETH",quoteAsset:"USDT"},{symbol:"BNBUSDT",label:"BNB/USDT",baseAsset:"BNB",quoteAsset:"USDT"},{symbol:"SOLUSDT",label:"SOL/USDT",baseAsset:"SOL",quoteAsset:"USDT"},{symbol:"XRPUSDT",label:"XRP/USDT",baseAsset:"XRP",quoteAsset:"USDT"},{symbol:"DOGEUSDT",label:"DOGE/USDT",baseAsset:"DOGE",quoteAsset:"USDT"},{symbol:"ADAUSDT",label:"ADA/USDT",baseAsset:"ADA",quoteAsset:"USDT"},{symbol:"AVAXUSDT",label:"AVAX/USDT",baseAsset:"AVAX",quoteAsset:"USDT"},{symbol:"DOTUSDT",label:"DOT/USDT",baseAsset:"DOT",quoteAsset:"USDT"},{symbol:"MATICUSDT",label:"MATIC/USDT",baseAsset:"MATIC",quoteAsset:"USDT"},{symbol:"LINKUSDT",label:"LINK/USDT",baseAsset:"LINK",quoteAsset:"USDT"},{symbol:"LTCUSDT",label:"LTC/USDT",baseAsset:"LTC",quoteAsset:"USDT"},{symbol:"UNIUSDT",label:"UNI/USDT",baseAsset:"UNI",quoteAsset:"USDT"},{symbol:"ATOMUSDT",label:"ATOM/USDT",baseAsset:"ATOM",quoteAsset:"USDT"},{symbol:"NEARUSDT",label:"NEAR/USDT",baseAsset:"NEAR",quoteAsset:"USDT"},{symbol:"APTUSDT",label:"APT/USDT",baseAsset:"APT",quoteAsset:"USDT"},{symbol:"ARBUSDT",label:"ARB/USDT",baseAsset:"ARB",quoteAsset:"USDT"},{symbol:"OPUSDT",label:"OP/USDT",baseAsset:"OP",quoteAsset:"USDT"},{symbol:"SUIUSDT",label:"SUI/USDT",baseAsset:"SUI",quoteAsset:"USDT"},{symbol:"SHIBUSDT",label:"SHIB/USDT",baseAsset:"SHIB",quoteAsset:"USDT"},{symbol:"TRXUSDT",label:"TRX/USDT",baseAsset:"TRX",quoteAsset:"USDT"},{symbol:"PEPEUSDT",label:"PEPE/USDT",baseAsset:"PEPE",quoteAsset:"USDT"},{symbol:"FTMUSDT",label:"FTM/USDT",baseAsset:"FTM",quoteAsset:"USDT"},{symbol:"FILUSDT",label:"FIL/USDT",baseAsset:"FIL",quoteAsset:"USDT"},{symbol:"AAVEUSDT",label:"AAVE/USDT",baseAsset:"AAVE",quoteAsset:"USDT"},{symbol:"INJUSDT",label:"INJ/USDT",baseAsset:"INJ",quoteAsset:"USDT"},{symbol:"RENDERUSDT",label:"RENDER/USDT",baseAsset:"RENDER",quoteAsset:"USDT"},{symbol:"FETUSDT",label:"FET/USDT",baseAsset:"FET",quoteAsset:"USDT"},{symbol:"WIFUSDT",label:"WIF/USDT",baseAsset:"WIF",quoteAsset:"USDT"},{symbol:"JUPUSDT",label:"JUP/USDT",baseAsset:"JUP",quoteAsset:"USDT"},{symbol:"ONDOUSDT",label:"ONDO/USDT",baseAsset:"ONDO",quoteAsset:"USDT"},{symbol:"ENAUSDT",label:"ENA/USDT",baseAsset:"ENA",quoteAsset:"USDT"},{symbol:"TIAUSDT",label:"TIA/USDT",baseAsset:"TIA",quoteAsset:"USDT"},{symbol:"SEIUSDT",label:"SEI/USDT",baseAsset:"SEI",quoteAsset:"USDT"},{symbol:"STXUSDT",label:"STX/USDT",baseAsset:"STX",quoteAsset:"USDT"},{symbol:"IMXUSDT",label:"IMX/USDT",baseAsset:"IMX",quoteAsset:"USDT"},{symbol:"GRTUSDT",label:"GRT/USDT",baseAsset:"GRT",quoteAsset:"USDT"},{symbol:"SANDUSDT",label:"SAND/USDT",baseAsset:"SAND",quoteAsset:"USDT"},{symbol:"MANAUSDT",label:"MANA/USDT",baseAsset:"MANA",quoteAsset:"USDT"},{symbol:"AXSUSDT",label:"AXS/USDT",baseAsset:"AXS",quoteAsset:"USDT"},{symbol:"GALAUSDT",label:"GALA/USDT",baseAsset:"GALA",quoteAsset:"USDT"},{symbol:"CHZUSDT",label:"CHZ/USDT",baseAsset:"CHZ",quoteAsset:"USDT"},{symbol:"FLOWUSDT",label:"FLOW/USDT",baseAsset:"FLOW",quoteAsset:"USDT"},{symbol:"ALGOUSDT",label:"ALGO/USDT",baseAsset:"ALGO",quoteAsset:"USDT"},{symbol:"XLMUSDT",label:"XLM/USDT",baseAsset:"XLM",quoteAsset:"USDT"},{symbol:"VETUSDT",label:"VET/USDT",baseAsset:"VET",quoteAsset:"USDT"},{symbol:"HBARUSDT",label:"HBAR/USDT",baseAsset:"HBAR",quoteAsset:"USDT"},{symbol:"ICPUSDT",label:"ICP/USDT",baseAsset:"ICP",quoteAsset:"USDT"},{symbol:"EGLDUSDT",label:"EGLD/USDT",baseAsset:"EGLD",quoteAsset:"USDT"},{symbol:"XTZUSDT",label:"XTZ/USDT",baseAsset:"XTZ",quoteAsset:"USDT"},{symbol:"EOSUSDT",label:"EOS/USDT",baseAsset:"EOS",quoteAsset:"USDT"},{symbol:"THETAUSDT",label:"THETA/USDT",baseAsset:"THETA",quoteAsset:"USDT"},{symbol:"BCHUSDT",label:"BCH/USDT",baseAsset:"BCH",quoteAsset:"USDT"},{symbol:"ETCUSDT",label:"ETC/USDT",baseAsset:"ETC",quoteAsset:"USDT"},{symbol:"NEOUSDT",label:"NEO/USDT",baseAsset:"NEO",quoteAsset:"USDT"},{symbol:"IOTAUSDT",label:"IOTA/USDT",baseAsset:"IOTA",quoteAsset:"USDT"},{symbol:"ZECUSDT",label:"ZEC/USDT",baseAsset:"ZEC",quoteAsset:"USDT"},{symbol:"DASHUSDT",label:"DASH/USDT",baseAsset:"DASH",quoteAsset:"USDT"},{symbol:"COMPUSDT",label:"COMP/USDT",baseAsset:"COMP",quoteAsset:"USDT"},{symbol:"MKRUSDT",label:"MKR/USDT",baseAsset:"MKR",quoteAsset:"USDT"},{symbol:"SNXUSDT",label:"SNX/USDT",baseAsset:"SNX",quoteAsset:"USDT"},{symbol:"CRVUSDT",label:"CRV/USDT",baseAsset:"CRV",quoteAsset:"USDT"},{symbol:"SUSHIUSDT",label:"SUSHI/USDT",baseAsset:"SUSHI",quoteAsset:"USDT"},{symbol:"1INCHUSDT",label:"1INCH/USDT",baseAsset:"1INCH",quoteAsset:"USDT"},{symbol:"YFIUSDT",label:"YFI/USDT",baseAsset:"YFI",quoteAsset:"USDT"},{symbol:"DYDXUSDT",label:"DYDX/USDT",baseAsset:"DYDX",quoteAsset:"USDT"},{symbol:"LDOUSDT",label:"LDO/USDT",baseAsset:"LDO",quoteAsset:"USDT"},{symbol:"RUNEUSDT",label:"RUNE/USDT",baseAsset:"RUNE",quoteAsset:"USDT"},{symbol:"KAVAUSDT",label:"KAVA/USDT",baseAsset:"KAVA",quoteAsset:"USDT"},{symbol:"ZILUSDT",label:"ZIL/USDT",baseAsset:"ZIL",quoteAsset:"USDT"},{symbol:"ENJUSDT",label:"ENJ/USDT",baseAsset:"ENJ",quoteAsset:"USDT"},{symbol:"BATUSDT",label:"BAT/USDT",baseAsset:"BAT",quoteAsset:"USDT"},{symbol:"ZRXUSDT",label:"ZRX/USDT",baseAsset:"ZRX",quoteAsset:"USDT"},{symbol:"OMGUSDT",label:"OMG/USDT",baseAsset:"OMG",quoteAsset:"USDT"},{symbol:"QTUMUSDT",label:"QTUM/USDT",baseAsset:"QTUM",quoteAsset:"USDT"},{symbol:"WAVESUSDT",label:"WAVES/USDT",baseAsset:"WAVES",quoteAsset:"USDT"},{symbol:"ICXUSDT",label:"ICX/USDT",baseAsset:"ICX",quoteAsset:"USDT"},{symbol:"ONTUSDT",label:"ONT/USDT",baseAsset:"ONT",quoteAsset:"USDT"},{symbol:"IOSTUSDT",label:"IOST/USDT",baseAsset:"IOST",quoteAsset:"USDT"},{symbol:"CELOUSDT",label:"CELO/USDT",baseAsset:"CELO",quoteAsset:"USDT"},{symbol:"ROSEUSDT",label:"ROSE/USDT",baseAsset:"ROSE",quoteAsset:"USDT"},{symbol:"ANKRUSDT",label:"ANKR/USDT",baseAsset:"ANKR",quoteAsset:"USDT"},{symbol:"OCEANUSDT",label:"OCEAN/USDT",baseAsset:"OCEAN",quoteAsset:"USDT"},{symbol:"STORJUSDT",label:"STORJ/USDT",baseAsset:"STORJ",quoteAsset:"USDT"},{symbol:"AUDIOUSDT",label:"AUDIO/USDT",baseAsset:"AUDIO",quoteAsset:"USDT"},{symbol:"BLURUSDT",label:"BLUR/USDT",baseAsset:"BLUR",quoteAsset:"USDT"},{symbol:"BONKUSDT",label:"BONK/USDT",baseAsset:"BONK",quoteAsset:"USDT"},{symbol:"FLOKIUSDT",label:"FLOKI/USDT",baseAsset:"FLOKI",quoteAsset:"USDT"},{symbol:"PYTHUSDT",label:"PYTH/USDT",baseAsset:"PYTH",quoteAsset:"USDT"},{symbol:"JTOUSDT",label:"JTO/USDT",baseAsset:"JTO",quoteAsset:"USDT"},{symbol:"TAOUSDT",label:"TAO/USDT",baseAsset:"TAO",quoteAsset:"USDT"},{symbol:"WLDUSDT",label:"WLD/USDT",baseAsset:"WLD",quoteAsset:"USDT"},{symbol:"STRKUSDT",label:"STRK/USDT",baseAsset:"STRK",quoteAsset:"USDT"},{symbol:"PIXELUSDT",label:"PIXEL/USDT",baseAsset:"PIXEL",quoteAsset:"USDT"},{symbol:"PORTALUSDT",label:"PORTAL/USDT",baseAsset:"PORTAL",quoteAsset:"USDT"},{symbol:"AIUSDT",label:"AI/USDT",baseAsset:"AI",quoteAsset:"USDT"},{symbol:"ARKMUSDT",label:"ARKM/USDT",baseAsset:"ARKM",quoteAsset:"USDT"},{symbol:"CYBERUSDT",label:"CYBER/USDT",baseAsset:"CYBER",quoteAsset:"USDT"},{symbol:"NTRNUSDT",label:"NTRN/USDT",baseAsset:"NTRN",quoteAsset:"USDT"},{symbol:"AGIXUSDT",label:"AGIX/USDT",baseAsset:"AGIX",quoteAsset:"USDT"},{symbol:"MASKUSDT",label:"MASK/USDT",baseAsset:"MASK",quoteAsset:"USDT"},{symbol:"GMTUSDT",label:"GMT/USDT",baseAsset:"GMT",quoteAsset:"USDT"},{symbol:"APEUSDT",label:"APE/USDT",baseAsset:"APE",quoteAsset:"USDT"},{symbol:"LRCUSDT",label:"LRC/USDT",baseAsset:"LRC",quoteAsset:"USDT"}];async function dn(){var e;const{data:t}=await E.auth.getUser();return((e=t.user)==null?void 0:e.id)??null}const Kn=va()(_a((t,e)=>({balance:1e6,initialBalance:1e6,selectedPair:"BTCUSDT",selectedInterval:"1m",positions:[],trades:[],usdToInr:84.5,setSelectedPair:r=>t({selectedPair:r}),setSelectedInterval:r=>t({selectedInterval:r}),loadExchangeRate:async()=>{const r=await Ta();t({usdToInr:r}),Bd(n=>t({usdToInr:n}))},loadFromDB:async()=>{try{const r=await dn();if(!r)return;const{data:n}=await E.from("portfolio_balance").select("*").eq("market","crypto").eq("user_id",r).single();n&&t({balance:Number(n.balance),initialBalance:Number(n.initial_balance)});const{data:s}=await E.from("paper_positions").select("*").eq("market","crypto").eq("user_id",r);s&&t({positions:s.map(a=>({id:a.id,pair:a.symbol,side:a.side,entryPrice:Number(a.entry_price),quantity:Number(a.quantity),currentPrice:Number(a.current_price)||Number(a.entry_price),timestamp:new Date(a.created_at).getTime()}))});const{data:i}=await E.from("paper_trades").select("*").eq("market","crypto").eq("user_id",r).order("created_at",{ascending:!1});i&&t({trades:i.map(a=>({id:a.id,pair:a.symbol,side:a.side,price:Number(a.price),quantity:Number(a.quantity),total:Number(a.total),timestamp:new Date(a.created_at).getTime(),pnl:a.pnl===null?void 0:Number(a.pnl)}))})}catch(r){console.error("Failed to load crypto data from DB:",r)}},updatePositionPrice:(r,n)=>{const{usdToInr:s}=e(),i=n*s;t(a=>({positions:a.positions.map(o=>o.pair===r?{...o,currentPrice:i}:o)}))},executeTrade:async(r,n,s,i)=>{const a=await dn();if(!a)return!1;const o=e(),c=s*o.usdToInr,l=c*i;if(n==="buy"&&l>o.balance)return!1;const u={id:crypto.randomUUID(),pair:r,side:n,price:c,quantity:i,total:l,timestamp:Date.now()};if(n==="buy"){const p={id:crypto.randomUUID(),pair:r,side:"long",entryPrice:c,quantity:i,currentPrice:c,timestamp:Date.now()},f=o.balance-l;t({balance:f,positions:[...o.positions,p],trades:[u,...o.trades]});const w=(await Promise.all([E.from("paper_trades").insert({id:u.id,symbol:r,side:n,price:c,quantity:i,total:l,market:"crypto",currency:"INR",user_id:a}),E.from("paper_positions").insert({id:p.id,symbol:r,side:"long",entry_price:c,quantity:i,current_price:c,market:"crypto",currency:"INR",user_id:a}),E.from("portfolio_balance").update({balance:f,updated_at:new Date().toISOString()}).eq("market","crypto").eq("user_id",a)])).find(y=>y.error);if(w!=null&&w.error)throw w.error;return await e().loadFromDB(),!0}else{const p=o.positions.find(m=>m.pair===r);if(!p||i>p.quantity)return!1;const f=c*i,h=(c-p.entryPrice)*i;u.pnl=h,u.total=f;const w=p.quantity-i,y=o.balance+f;if(w<=0){t({balance:y,positions:o.positions.filter(T=>T.id!==p.id),trades:[u,...o.trades]});const g=(await Promise.all([E.from("paper_trades").insert({id:u.id,symbol:r,side:n,price:c,quantity:i,total:f,pnl:h,market:"crypto",currency:"INR",user_id:a}),E.from("paper_positions").delete().eq("id",p.id),E.from("portfolio_balance").update({balance:y,updated_at:new Date().toISOString()}).eq("market","crypto").eq("user_id",a)])).find(T=>T.error);if(g!=null&&g.error)throw g.error}else{t({balance:y,positions:o.positions.map(T=>T.id===p.id?{...T,quantity:w}:T),trades:[u,...o.trades]});const g=(await Promise.all([E.from("paper_trades").insert({id:u.id,symbol:r,side:n,price:c,quantity:i,total:f,pnl:h,market:"crypto",currency:"INR",user_id:a}),E.from("paper_positions").update({quantity:w}).eq("id",p.id),E.from("portfolio_balance").update({balance:y,updated_at:new Date().toISOString()}).eq("market","crypto").eq("user_id",a)])).find(T=>T.error);if(g!=null&&g.error)throw g.error}return await e().loadFromDB(),!0}},closePosition:async r=>{const n=await dn();if(!n)return!1;const s=e(),i=s.positions.find(p=>p.id===r);if(!i)return!1;const a=(i.currentPrice-i.entryPrice)*i.quantity,o={id:crypto.randomUUID(),pair:i.pair,side:"sell",price:i.currentPrice,quantity:i.quantity,total:i.currentPrice*i.quantity,timestamp:Date.now(),pnl:a},c=s.balance+o.total;t({balance:c,positions:s.positions.filter(p=>p.id!==r),trades:[o,...s.trades]});const u=(await Promise.all([E.from("paper_trades").insert({id:o.id,symbol:i.pair,side:"sell",price:i.currentPrice,quantity:i.quantity,total:o.total,pnl:a,market:"crypto",currency:"INR",user_id:n}),E.from("paper_positions").delete().eq("id",r),E.from("portfolio_balance").update({balance:c,updated_at:new Date().toISOString()}).eq("market","crypto").eq("user_id",n)])).find(p=>p.error);if(u!=null&&u.error)throw u.error;return await e().loadFromDB(),!0}}),{name:"crypto-store",partialize:t=>({balance:t.balance,initialBalance:t.initialBalance,selectedPair:t.selectedPair,selectedInterval:t.selectedInterval,positions:t.positions,trades:t.trades,usdToInr:t.usdToInr})})),Sa=b.createContext({user:null,session:null,loading:!0,signOut:async()=>{}}),yt=()=>b.useContext(Sa);function Bs(){try{localStorage.removeItem("trading-store"),localStorage.removeItem("crypto-store")}catch{}Gn.setState({balance:1e6,initialBalance:1e6,positions:[],trades:[],watchlist:[],watchlistLoaded:!1,currentChartPrice:0,selectedSymbol:"NIFTY 50"}),Kn.setState({balance:1e6,initialBalance:1e6,positions:[],trades:[]})}function Vd({children:t}){const[e,r]=b.useState(null),[n,s]=b.useState(null),[i,a]=b.useState(!0);b.useEffect(()=>{let c=null;const{data:{subscription:l}}=E.auth.onAuthStateChange((u,p)=>{var h;const f=((h=p==null?void 0:p.user)==null?void 0:h.id)??null;(u==="SIGNED_OUT"||f&&c&&f!==c)&&Bs(),u==="SIGNED_IN"&&f&&setTimeout(()=>{N(()=>import("./pushNotifications-DgI5XR7D.js"),__vite__mapDeps([0,1,2,3,4,5]),import.meta.url).then(w=>w.initPushNotifications(f)).catch(()=>{}),N(()=>Promise.resolve().then(()=>Fi),void 0,import.meta.url).then(w=>w.setAnalyticsUserId(f)).catch(()=>{})},0),u==="SIGNED_OUT"&&N(()=>Promise.resolve().then(()=>Fi),void 0,import.meta.url).then(w=>w.setAnalyticsUserId(null)).catch(()=>{}),c=f,s(p),r((p==null?void 0:p.user)??null),a(!1)});return E.auth.getSession().then(({data:{session:u}})=>{var p;c=((p=u==null?void 0:u.user)==null?void 0:p.id)??null,s(u),r((u==null?void 0:u.user)??null),a(!1)}),()=>l.unsubscribe()},[]);const o=async()=>{Bs(),await E.auth.signOut()};return d.jsx(Sa.Provider,{value:{user:e,session:n,loading:i,signOut:o},children:t})}function Ia(t,e){return`u:${t}:${e}`}function Aa(t,e){const r=Ia(t,e),n=localStorage.getItem(r);if(n!==null)return Number(n);const s=localStorage.getItem(e);return s!==null?(localStorage.setItem(r,s),Number(s)):0}function $d(t,e){const r=Ia(t,e),s=Aa(t,e)+1;return localStorage.setItem(r,String(s)),s}const qd={TRADE_EXECUTED:10,FIRST_TRADE:50,FIRST_TRADE_OF_DAY:15,PROFIT_MILESTONE_10K:50,PROFIT_MILESTONE_1L:100,PROFIT_MILESTONE_10L:200,AI_INSIGHT_USED:8,BACKTEST_USED:15,LEARNING_COMPLETED:20,WATCHLIST_ADD:5,US_MARKET_TRADE:15,DAILY_LOGIN:5,WIN_STREAK_3:30,WIN_STREAK_5:60,WIN_STREAK_10:120,VIEW_STOCK_DETAIL:0,USE_INDICATOR:0,SAVE_STRATEGY:20,DAILY_MISSION_COMPLETE:0},Wd={WATCHLIST_ADD:5,AI_INSIGHT_USED:10},Hd={1:5,2:10,3:15,5:25,7:50,14:100,30:200};function zd(t){let e=5;for(const[r,n]of Object.entries(Hd))t>=Number(r)&&(e=n);return e}const Pn=[{id:"trade_2",title:"Active Trader",description:"Execute 2 trades today",target:2,xpReward:20,trackAction:"TRADE_EXECUTED"},{id:"trade_5",title:"Power Trader",description:"Execute 5 trades today",target:5,xpReward:40,trackAction:"TRADE_EXECUTED"},{id:"ai_3",title:"AI Explorer",description:"Use AI insight 3 times",target:3,xpReward:15,trackAction:"AI_INSIGHT_USED"},{id:"ai_5",title:"Signal Hunter",description:"Use AI insight 5 times",target:5,xpReward:25,trackAction:"AI_INSIGHT_USED"},{id:"backtest_1",title:"Time Machine",description:"Run 1 backtest today",target:1,xpReward:20,trackAction:"BACKTEST_USED"},{id:"backtest_2",title:"Strategy Tester",description:"Run 2 backtests today",target:2,xpReward:30,trackAction:"BACKTEST_USED"},{id:"watchlist_1",title:"Quick Add",description:"Add 1 stock to watchlist",target:1,xpReward:8,trackAction:"WATCHLIST_ADD"},{id:"watchlist_3",title:"Watchful Eye",description:"Add 3 stocks to watchlist",target:3,xpReward:12,trackAction:"WATCHLIST_ADD"},{id:"view_5",title:"Market Scout",description:"View 5 stock details",target:5,xpReward:10,trackAction:"VIEW_STOCK_DETAIL"},{id:"view_8",title:"Deep Scanner",description:"View 8 stock details",target:8,xpReward:18,trackAction:"VIEW_STOCK_DETAIL"},{id:"indicator_2",title:"Chart Analyst",description:"Use 2 chart indicators",target:2,xpReward:15,trackAction:"USE_INDICATOR"},{id:"indicator_4",title:"Indicator Pro",description:"Use 4 chart indicators",target:4,xpReward:25,trackAction:"USE_INDICATOR"}];function Gd(t,e,r){let n=2166136261;const s=`${t}:${e.id}:${e.trackAction}:${r}`;for(let o=0;o<s.length;o++)n^=s.charCodeAt(o),n=Math.imul(n,16777619);let i=n+r*2654435761>>>0;i=i+1831565813>>>0;let a=Math.imul(i^i>>>15,1|i);return a=a+Math.imul(a^a>>>7,61|a)^a,((a^a>>>14)>>>0)/4294967296}function Kd(t,e=3,r=[],n=[]){const s=Pn.map((l,u)=>({mission:l,score:Gd(t,l,u)})).sort((l,u)=>l.score-u.score).map(l=>l.mission),i=new Set(r),a=new Set(n),o=[],c=new Set;for(const l of s)if(!i.has(l.id)&&!a.has(l.trackAction)&&!c.has(l.trackAction)&&(o.push(l),c.add(l.trackAction),o.length===e))return o;for(const l of s)if(!i.has(l.id)&&!c.has(l.trackAction)&&(o.push(l),c.add(l.trackAction),o.length===e))return o;for(const l of s)if(!o.some(u=>u.id===l.id)&&(o.push(l),o.length===e))break;return o}function ht(t){return t<=0?0:Math.floor(50*Math.pow(t,1.5))}function Cn(t){const e=Math.max(0,t);let r=1;for(;e>=ht(r);)r++;return Math.max(1,r)}function Vs(t){const e=Math.max(1,t),r=e<=1?0:ht(e-1),n=ht(e);return Math.max(0,n-r)}function $s(t,e){const r=Math.max(0,t),n=Cn(r),s=Math.max(1,Math.min(e,n)),i=s<=1?0:ht(s-1),a=ht(s);if(a<=i)return 100;const o=(r-i)/(a-i)*100;return Math.min(100,Math.max(0,o))}const Xd=[{tag:"Beginner",minLevel:1},{tag:"Rookie",minLevel:3},{tag:"Amateur",minLevel:8},{tag:"Intermediate",minLevel:15},{tag:"Pro",minLevel:30},{tag:"Expert",minLevel:50},{tag:"Master",minLevel:75},{tag:"Grandmaster",minLevel:100},{tag:"Mythic",minLevel:150},{tag:"Immortal",minLevel:200}];function qs(t){let e="Beginner";for(const r of Xd)t>=r.minLevel&&(e=r.tag);return e}const Xn=[{id:"first_trade",title:"First Steps",description:"Complete your first trade",category:"trading",icon:"rocket",xpReward:50},{id:"trades_10",title:"10 Trades",description:"Execute 10 trades",category:"trading",icon:"bar-chart-3",xpReward:30},{id:"trades_50",title:"Active Trader",description:"Execute 50 trades",category:"trading",icon:"zap",xpReward:80},{id:"trades_100",title:"Century",description:"Execute 100 trades",category:"trading",icon:"award",xpReward:150},{id:"trades_250",title:"Quarter Thousand",description:"Execute 250 trades",category:"trading",icon:"target",xpReward:200},{id:"trades_500",title:"Half-K Trader",description:"Execute 500 trades",category:"trading",icon:"swords",xpReward:300},{id:"profit_10k",title:"First ₹10K",description:"Reach ₹10,000 profit",category:"trading",icon:"indian-rupee",xpReward:50},{id:"profit_1l",title:"Lakhpati",description:"Reach ₹1,00,000 profit",category:"trading",icon:"trophy",xpReward:100},{id:"profit_10l",title:"Millionaire",description:"Reach ₹10,00,000 profit",category:"trading",icon:"crown",xpReward:200},{id:"win_streak_3",title:"On a Roll",description:"3 winning trades in a row",category:"trading",icon:"flame",xpReward:30},{id:"win_streak_5",title:"Hot Streak",description:"5 winning trades in a row",category:"trading",icon:"sparkles",xpReward:60},{id:"win_streak_10",title:"Unstoppable",description:"10 winning trades in a row",category:"trading",icon:"shield-check",xpReward:120},{id:"long_trade_10",title:"Bull Run",description:"Execute 10 long trades",category:"trading",icon:"arrow-up-circle",xpReward:25},{id:"short_trade_10",title:"Bear Attack",description:"Execute 10 short trades",category:"trading",icon:"arrow-down-circle",xpReward:25},{id:"us_first_trade",title:"Global Trader",description:"Make your first US market trade",category:"market",icon:"globe",xpReward:40},{id:"multi_market",title:"Multi-Market",description:"Trade in both Indian & US markets",category:"market",icon:"map",xpReward:60},{id:"crypto_trader",title:"Crypto Explorer",description:"Make a crypto trade",category:"market",icon:"bitcoin",xpReward:40},{id:"crypto_10",title:"Crypto Regular",description:"Make 10 crypto trades",category:"market",icon:"coins",xpReward:60},{id:"us_trade_10",title:"Wall Street Regular",description:"Make 10 US market trades",category:"market",icon:"landmark",xpReward:60},{id:"learn_rsi",title:"RSI Scholar",description:"View the RSI indicator info",category:"learning",icon:"trending-up",xpReward:20},{id:"learn_ema",title:"EMA Expert",description:"View the EMA indicator info",category:"learning",icon:"trending-down",xpReward:20},{id:"learn_5",title:"Knowledge Seeker",description:"Complete 5 learning concepts",category:"learning",icon:"brain",xpReward:50},{id:"learn_10",title:"Market Scholar",description:"Complete 10 learning concepts",category:"learning",icon:"graduation-cap",xpReward:100},{id:"learn_all",title:"Master of Markets",description:"Master every indicator term",category:"learning",icon:"book-open-check",xpReward:200},{id:"used_backtest",title:"Time Traveler",description:"Use backtesting for the first time",category:"features",icon:"timer",xpReward:30},{id:"backtest_5",title:"Strategy Scientist",description:"Run 5 backtests",category:"features",icon:"flask-conical",xpReward:50},{id:"backtest_20",title:"Backtest Guru",description:"Run 20 backtests",category:"features",icon:"test-tubes",xpReward:100},{id:"ai_5",title:"AI Curious",description:"Use AI insights 5 times",category:"features",icon:"bot",xpReward:30},{id:"ai_10",title:"AI Power User",description:"Use AI insights 10 times",category:"features",icon:"sparkle",xpReward:60},{id:"ai_25",title:"AI Analyst",description:"Use AI insights 25 times",category:"features",icon:"brain-circuit",xpReward:100},{id:"watchlist_5",title:"Watchful Eye",description:"Add 5 stocks to watchlist",category:"features",icon:"eye",xpReward:20},{id:"watchlist_15",title:"Market Tracker",description:"Add 15 stocks to watchlist",category:"features",icon:"list-checks",xpReward:40},{id:"streak_7",title:"Weekly Warrior",description:"7-day login streak",category:"features",icon:"flame",xpReward:50},{id:"streak_14",title:"Dedicated Trader",description:"14-day login streak",category:"features",icon:"shield",xpReward:100},{id:"streak_30",title:"Monthly Master",description:"30-day login streak",category:"features",icon:"calendar-check",xpReward:200},{id:"used_drawing",title:"Chart Artist",description:"Use a drawing tool on charts",category:"features",icon:"pencil-ruler",xpReward:20},{id:"drawings_10",title:"Technical Painter",description:"Create 10 chart drawings",category:"features",icon:"pen-tool",xpReward:40},{id:"used_indicator",title:"Indicator Novice",description:"Add your first chart indicator",category:"features",icon:"activity",xpReward:15},{id:"indicators_5",title:"Indicator Collector",description:"Use 5 different indicators",category:"features",icon:"gauge",xpReward:40},{id:"created_sip",title:"SIP Starter",description:"Create your first SIP plan",category:"features",icon:"calendar-plus",xpReward:30},{id:"sip_3",title:"Disciplined Investor",description:"Create 3 SIP plans",category:"features",icon:"repeat",xpReward:60},{id:"used_strategy",title:"Strategy Crafter",description:"Save a custom strategy",category:"features",icon:"puzzle",xpReward:30},{id:"used_export",title:"Data Exporter",description:"Export trade data as CSV",category:"features",icon:"download",xpReward:15},{id:"used_price_alert",title:"Alert Setter",description:"Set your first price alert",category:"features",icon:"bell-ring",xpReward:15},{id:"alerts_5",title:"Alert Pro",description:"Set 5 price alerts",category:"features",icon:"bell-plus",xpReward:30},{id:"used_fullscreen",title:"Full Focus",description:"Use fullscreen chart mode",category:"features",icon:"maximize",xpReward:10},{id:"explain_chart",title:"Chart Whisperer",description:"Use Explain Chart feature",category:"features",icon:"message-circle-question",xpReward:20},{id:"viewed_50_stocks",title:"Stock Scanner",description:"View 50 different stock details",category:"features",icon:"scan-search",xpReward:50},{id:"mission_complete_10",title:"Mission Accomplished",description:"Complete 10 daily missions",category:"features",icon:"check-check",xpReward:60},{id:"trades_1000",title:"Thousand Club",description:"Execute 1000 trades",category:"trading",icon:"medal",xpReward:500}];function Yd(t){return Xn.find(e=>e.id===t)}function Jd(t){const e={2:"Trading Journey Started",5:"Getting the Hang of It",10:"Serious Trader",15:"Market Navigator",20:"Rising Star",25:"Silver Trader",30:"Pro Status Unlocked",40:"Veteran Trader",50:"Half Century — Expert",75:"Master Trader",100:"Grandmaster Achieved!",150:"Mythic Status!",200:"Immortal Legend!"};return e[t]?e[t]:t>200&&t%50===0?`Level ${t} — Unstoppable!`:t>200&&t%100===0?`Level ${t} — Legendary!`:null}const Ws=[{id:"default",label:"Default",gradient:"from-primary/30 to-primary/10",icon:"user"},{id:"bull",label:"Bull",gradient:"from-primary/30 to-primary/10",icon:"trending-up"},{id:"bear",label:"Bear",gradient:"from-primary/30 to-primary/10",icon:"trending-down"},{id:"whale",label:"Whale",gradient:"from-primary/30 to-primary/10",icon:"fish"},{id:"diamond",label:"Diamond",gradient:"from-primary/30 to-primary/10",icon:"gem"},{id:"fire",label:"Fire",gradient:"from-primary/30 to-primary/10",icon:"flame"},{id:"star",label:"Star",gradient:"from-primary/30 to-primary/10",icon:"star"},{id:"shield",label:"Shield",gradient:"from-primary/30 to-primary/10",icon:"shield"},{id:"rocket",label:"Rocket",gradient:"from-primary/30 to-primary/10",icon:"rocket"},{id:"crown",label:"Crown",gradient:"from-primary/30 to-primary/10",icon:"crown"},{id:"lightning",label:"Lightning",gradient:"from-primary/30 to-primary/10",icon:"zap"},{id:"trophy",label:"Trophy",gradient:"from-primary/30 to-primary/10",icon:"trophy"}];function Rb(t){return Ws.find(e=>e.id===t)||Ws[0]}function Zd(){const{user:t}=yt(),[e,r]=b.useState({currentStreak:0,longestStreak:0,lastLoginDate:"",todayCheckedIn:!1}),[n,s]=b.useState(0),i=b.useCallback(async()=>{if(!t)return 0;const{data:a,error:o}=await E.rpc("check_in_streak",{_user_id:t.id});if(o)return console.error("[Streak] check_in_streak RPC failed:",o),0;const c=a;if(!c||c.error)return console.error("[Streak] check_in_streak error:",c==null?void 0:c.error),0;const l=Number(c.current_streak),u=Number(c.longest_streak),p=!!c.already_checked_in,f=new Date().toISOString().split("T")[0];if(r({currentStreak:l,longestStreak:u,lastLoginDate:f,todayCheckedIn:!0}),p)return 0;const h=zd(l);return s(h),h},[t]);return b.useEffect(()=>{t&&i()},[t,i]),{streak:e,streakXPEarned:n}}function Hs(){const t=new Date,e=t.getFullYear(),r=String(t.getMonth()+1).padStart(2,"0"),n=String(t.getDate()).padStart(2,"0");return`${e}-${r}-${n}`}function Qd(t,e){if(t.length!==e.length)return!1;const r=[...t].sort(),n=[...e].sort();return r.every((s,i)=>s===n[i])}function eu(){const{user:t}=yt(),[e,r]=b.useState([]),[n,s]=b.useState(!0),i=b.useRef(!1),a=b.useCallback(async()=>{if(!(!t||i.current)){i.current=!0;try{const c=Hs(),{data:l}=await E.from("daily_missions").select("mission_id, mission_date").eq("user_id",t.id).lt("mission_date",c).order("mission_date",{ascending:!1}),u=[...new Set((l||[]).map(S=>S.mission_date))].slice(0,2),p=u[0],f=(l||[]).filter(S=>S.mission_date===p).map(S=>S.mission_id),h=(l||[]).filter(S=>u.includes(S.mission_date)).map(S=>S.mission_id),w=f.map(S=>{var O;return(O=Pn.find(G=>G.id===S))==null?void 0:O.trackAction}).filter(S=>!!S),y=()=>Kd(`${c}:${t.id}`,3,h,w),m=S=>({id:S.id,missionId:S.mission_id,title:S.title,description:S.description,target:S.target,progress:S.progress,xpReward:S.xp_reward,completed:S.completed}),{data:g}=await E.from("daily_missions").select("*").eq("user_id",t.id).eq("mission_date",c);if(g&&g.length>0){const S=g.map(j=>j.mission_id),O=g.every(j=>!j.completed&&j.progress===0),G=f.length>0&&Qd(S,f);if(!O||!G){r(g.map(m)),s(!1);return}const I=y();await Promise.all(g.map((j,$)=>E.rpc("reroll_daily_mission",{_user_id:t.id,_mission_db_id:j.id,_new_mission_id:I[$].id,_new_title:I[$].title,_new_description:I[$].description,_new_target:I[$].target,_new_xp_reward:I[$].xpReward})));const{data:U}=await E.from("daily_missions").select("*").eq("user_id",t.id).eq("mission_date",c);U&&r(U.map(m)),s(!1);return}const x=y().map(S=>({user_id:t.id,mission_date:c,mission_id:S.id,title:S.title,description:S.description,target:S.target,progress:0,xp_reward:S.xpReward,completed:!1})),{data:D}=await E.from("daily_missions").insert(x).select();D&&r(D.map(m)),s(!1)}finally{i.current=!1}}},[t]);b.useEffect(()=>{a()},[a]);const o=b.useCallback(async c=>{if(!t)return{completedMission:null,xp:0};const l=Hs(),u=Pn.filter(T=>T.trackAction===c).map(T=>T.id);if(u.length===0)return{completedMission:null,xp:0};const{data:p}=await E.from("daily_missions").select("*").eq("user_id",t.id).eq("mission_date",l).eq("completed",!1).in("mission_id",u);if(!p)return{completedMission:null,xp:0};const f=p[0];if(!f)return{completedMission:null,xp:0};const{data:h,error:w}=await E.rpc("update_mission_progress",{_user_id:t.id,_mission_id:f.id});if(w)return console.error("[Missions] progress update failed:",w),{completedMission:null,xp:0};const y=h;if(!y||y.error)return{completedMission:null,xp:0};const m=Number(y.progress),g=!!y.completed;return r(T=>T.map(x=>x.id===f.id?{...x,progress:m,completed:g||x.completed}:x)),g?{completedMission:{id:f.id,missionId:f.mission_id,title:f.title,description:f.description,target:f.target,progress:m,xpReward:f.xp_reward,completed:!0},xp:f.xp_reward}:{completedMission:null,xp:0}},[t]);return{missions:e,loading:n,trackAction:o,refetch:a}}function tu(){const{user:t}=yt();return{checkAndIncrement:b.useCallback(async r=>{if(!t)return!1;const n=Wd[r];if(!n)return!0;const{data:s,error:i}=await E.rpc("check_and_increment_xp_cap",{_user_id:t.id,_action_type:r,_cap:n});return i?(console.error("XP cap check failed:",i),!1):s===!0},[t])}}function ru(){const{user:t}=yt(),[e,r]=b.useState({xp:0,level:1,tag:"Beginner",progress:0,xpToNext:50,xpInLevel:0,unlockedAchievements:[]}),[n,s]=b.useState(!0),[i,a]=b.useState(null),[o,c]=b.useState(null),l=b.useRef([]),u=b.useRef(!1),p=b.useRef(null);b.useEffect(()=>{(t==null?void 0:t.id)!==p.current&&(u.current=!1,p.current=(t==null?void 0:t.id)??null,s(!0),r({xp:0,level:1,tag:"Beginner",progress:0,xpToNext:50,xpInLevel:0,unlockedAchievements:[]}))},[t==null?void 0:t.id]);const{streak:f,streakXPEarned:h}=Zd(),{missions:w,trackAction:y,refetch:m}=eu(),{checkAndIncrement:g}=tu(),T=b.useCallback(async()=>{if(t)try{const[A,F]=await Promise.all([E.from("user_levels").select("*").eq("user_id",t.id).single(),E.from("user_achievements").select("achievement_id").eq("user_id",t.id)]);let L=0,M=1,K="Beginner";A.data?(L=A.data.xp,M=A.data.level,K=A.data.tag):await E.from("user_levels").insert({user_id:t.id,xp:0,level:1,tag:"Beginner"});const Z=(F.data||[]).map(V=>V.achievement_id),ce=Cn(L),R=Math.max(1,Math.min(M,ce)),Q=R<=1?0:ht(R-1),se=Vs(R),B=Math.max(0,L-Q);r({xp:L,level:R,tag:qs(R),progress:$s(L,R),xpToNext:se,xpInLevel:Math.min(B,se),unlockedAchievements:Z})}catch(A){console.error("[Gamification] fetch error:",A)}finally{s(!1)}},[t]),x=b.useRef(!1);b.useEffect(()=>{h>0&&t&&!n&&u.current&&!x.current&&(x.current=!0,D(h))},[h,n]),b.useEffect(()=>{t&&!u.current&&(u.current=!0,T())},[t,T]);const D=b.useCallback(async A=>{if(!t||A<=0)return;const{data:F,error:L}=await E.rpc("award_xp",{_user_id:t.id,_amount:A}),M=F;if(L||!M||M.error){console.error("[Gamification] XP update failed:",L||(M==null?void 0:M.error));return}const K=Number(M.xp),Z=Number(M.level),ce=Cn(K),R=qs(ce),Q=Number(M.prev_level),se=ce<=1?0:ht(ce-1),B=Vs(ce),V=Math.max(0,K-se);if(r(H=>({...H,xp:K,level:ce,tag:R,progress:$s(K,ce),xpToNext:B,xpInLevel:Math.min(V,B)})),c({amount:A,timestamp:Date.now()}),Z>Q){const H=Jd(Z);a(le=>{const Ne={type:"level_up",level:Z,milestone:H};return le?(l.current.push(Ne),le):Ne})}},[t]),S=b.useRef(e.unlockedAchievements);S.current=e.unlockedAchievements;const O=b.useCallback(async A=>{if(!t||S.current.includes(A))return;const F=Yd(A);F&&(r(L=>({...L,unlockedAchievements:[...L.unlockedAchievements,A]})),await E.from("user_achievements").insert({user_id:t.id,achievement_id:A}),await D(F.xpReward),a(L=>{const M={type:"achievement",achievement:F};return L?(l.current.push(M),L):M}))},[t,D]),G=b.useCallback(async A=>{if(!t)return 0;const F=$d(t.id,A),L={drawing_uses:[["used_drawing",1],["drawings_10",10]],indicator_uses:[["used_indicator",1],["indicators_5",5]],sip_count:[["created_sip",1],["sip_3",3]],strategy_uses:[["used_strategy",1]],export_uses:[["used_export",1]],price_alert_count:[["used_price_alert",1],["alerts_5",5]],fullscreen_uses:[["used_fullscreen",1]],explain_chart_uses:[["explain_chart",1]],missions_completed:[["mission_complete_10",10]]};for(const[M,K]of L[A]??[])F>=K&&await O(M);return F},[t,O]),I={AI_INSIGHT_USED:"ai_insight_uses",BACKTEST_USED:"backtest_uses",USE_INDICATOR:"indicator_uses",SAVE_STRATEGY:"strategy_uses",VIEW_STOCK_DETAIL:"stocks_viewed_count"},U=b.useCallback(async A=>{if(!t)return;const F=I[A];if(F&&G(F).catch(()=>{}),await g(A)){const K=qd[A];await D(K)}const M=await y(A);M.completedMission&&(G("missions_completed").catch(()=>{}),await D(M.xp),a(K=>{const Z={type:"mission_complete",missionTitle:M.completedMission.title,xpGained:M.xp};return K?(l.current.push(Z),K):Z}))},[t,g,D,y,G]),j=b.useCallback(()=>{a(l.current.shift()??null)},[]),$=b.useCallback(()=>c(null),[]);return{...e,loading:n,celebration:i,xpGainEvent:o,streak:f,missions:w,awardXP:U,trackFeatureUse:G,unlockAchievement:O,dismissCelebration:j,dismissXPGain:$,allAchievements:Xn,refetchMissions:m}}const nu={first_trade:t=>k(t.totalTrades,1),trades_10:t=>k(t.totalTrades,10),trades_50:t=>k(t.totalTrades,50),trades_100:t=>k(t.totalTrades,100),trades_250:t=>k(t.totalTrades,250),trades_500:t=>k(t.totalTrades,500),profit_10k:t=>k(t.totalProfit,1e4,"₹"),profit_1l:t=>k(t.totalProfit,1e5,"₹"),profit_10l:t=>k(t.totalProfit,1e6,"₹"),win_streak_3:t=>k(t.winningStreak,3),win_streak_5:t=>k(t.winningStreak,5),win_streak_10:t=>k(t.winningStreak,10),long_trade_10:t=>k(t.longTrades,10),short_trade_10:t=>k(t.shortTrades,10),us_first_trade:t=>k(t.usMarketTrades,1),multi_market:t=>k(t.marketsTraded,2),crypto_trader:t=>k(t.cryptoTrades,1),crypto_10:t=>k(t.cryptoTrades,10),us_trade_10:t=>k(t.usMarketTrades,10),learn_rsi:t=>k(t.rsiTaps,1),learn_ema:t=>k(t.emaTaps,1),learn_5:t=>k(t.learningTermsMastered,5),learn_10:t=>k(t.learningTermsMastered,10),learn_all:t=>k(t.learningTermsMastered,Math.max(t.learningTermsTotal,1)),used_backtest:t=>k(t.backtestUses,1),backtest_5:t=>k(t.backtestUses,5),backtest_20:t=>k(t.backtestUses,20),ai_5:t=>k(t.aiInsightUses,5),ai_10:t=>k(t.aiInsightUses,10),ai_25:t=>k(t.aiInsightUses,25),watchlist_5:t=>k(t.watchlistCount,5),watchlist_15:t=>k(t.watchlistCount,15),streak_7:t=>k(t.loginStreak,7),streak_14:t=>k(t.loginStreak,14),streak_30:t=>k(t.loginStreak,30),used_drawing:t=>k(t.drawingUses,1),drawings_10:t=>k(t.drawingUses,10),used_indicator:t=>k(t.indicatorUses,1),indicators_5:t=>k(t.indicatorUses,5),created_sip:t=>k(t.sipCount,1),sip_3:t=>k(t.sipCount,3),used_strategy:t=>k(t.strategyUses,1),used_export:t=>k(t.exportUses,1),used_price_alert:t=>k(t.priceAlertCount,1),alerts_5:t=>k(t.priceAlertCount,5),used_fullscreen:t=>k(t.fullscreenUses,1),explain_chart:t=>k(t.explainChartUses,1),viewed_50_stocks:t=>k(t.stocksViewed,50),mission_complete_10:t=>k(t.missionsCompleted,10),trades_1000:t=>k(t.totalTrades,1e3)};function k(t,e,r){const n=Math.max(0,Math.floor(t)),s=e>0?Math.min(100,n/e*100):0;return{current:Math.min(n,e),target:e,percent:s,unit:r}}function su(t,e,r){const n=nu[t.id];if(!n)return{current:r?1:0,target:1,percent:r?100:0};const s=n(e);return r?{...s,current:s.target,percent:100}:s}function Db(t){const e=r=>t.unit==="₹"?r>=1e7?`₹${(r/1e7).toFixed(1)}Cr`:r>=1e5?`₹${(r/1e5).toFixed(1)}L`:r>=1e3?`₹${(r/1e3).toFixed(0)}k`:`₹${Math.round(r)}`:r.toLocaleString();return`${e(t.current)} / ${e(t.target)}`}const Xt={rsi:{term:"RSI (Relative Strength Index)",definition:"Measures overbought/oversold momentum on a scale of 0–100.",whyItMatters:"Above 70 → Overbought (may reverse down). Below 30 → Oversold (may reverse up). Helps identify exhaustion points in a trend.",commonMistake:"Blindly buying at RSI 30 or selling at 70 without confirming with trend direction. RSI can stay overbought/oversold for extended periods in strong trends.",proTip:"Combine RSI with trend analysis — RSI divergence (price makes new high but RSI doesn't) is a stronger signal than RSI levels alone."},macd:{term:"MACD (Moving Average Convergence Divergence)",definition:"Shows the relationship between two EMAs (12 & 26 period) to identify momentum shifts.",whyItMatters:"MACD crossing above signal line → Bullish momentum building. Crossing below → Bearish momentum. Histogram shows the strength of the move.",commonMistake:"Using MACD in isolation during sideways/choppy markets — it generates many false crossover signals when there's no clear trend.",proTip:"Look for MACD divergence with price — when price makes a lower low but MACD makes a higher low, it often signals a potential trend reversal."},ema:{term:"EMA (Exponential Moving Average)",definition:"A weighted moving average that gives more importance to recent prices, making it faster to react than SMA.",whyItMatters:"EMA 20 → Short-term trend. EMA 50 → Medium-term trend. EMA 200 → Long-term trend. Price above EMA = bullish bias; below = bearish bias.",commonMistake:'Trading every EMA crossover signal. Short-term crossovers in choppy markets create "whipsaw" — repeated false signals.',proTip:'Use multiple EMAs together. When 20 EMA > 50 EMA > 200 EMA and price is above all three, the trend is strongly bullish ("stacked EMAs").'},sma:{term:"SMA (Simple Moving Average)",definition:"Average closing price over a set period. All prices are weighted equally.",whyItMatters:"SMA smooths out noise and shows the underlying trend direction. The 200-day SMA is widely watched as a bull/bear market divider.",commonMistake:"Using very short SMA periods (5-10) for trend analysis — they react to noise and create too many false signals.",proTip:'The "Golden Cross" (50 SMA crossing above 200 SMA) and "Death Cross" (50 crossing below 200) are widely watched institutional signals.'},bollinger:{term:"Bollinger Bands",definition:"Three bands plotted at ±2 standard deviations from a 20-period moving average, showing volatility.",whyItMatters:"Bands squeeze → Low volatility, big move coming. Price touching upper band → Extended. Price at lower band → Compressed. Width indicates market volatility.",commonMistake:'Assuming price touching the upper band always means "sell" — in strong uptrends, price can "walk the band" staying near the upper boundary.',proTip:'Watch for "Bollinger Squeeze" — when bands narrow significantly, expect a volatile breakout. Combine with volume to confirm the direction.'},stochastic:{term:"Stochastic Oscillator",definition:"Compares closing price to the high-low range over 14 periods. Outputs %K and %D lines (0-100).",whyItMatters:"Above 80 → Overbought zone. Below 20 → Oversold zone. %K crossing %D gives timing signals for potential reversals.",commonMistake:"Using stochastic alone in trending markets — it stays overbought/oversold for long periods during strong trends, giving premature reversal signals.",proTip:"Stochastic works best in range-bound markets. In trending markets, use it only for pullback entries in the direction of the trend."},vwap:{term:"VWAP (Volume Weighted Average Price)",definition:'The average price weighted by volume — shows the "fair value" level for the day.',whyItMatters:"Price above VWAP → Buyers in control. Price below → Sellers in control. Institutional traders use VWAP as a benchmark for execution quality.",commonMistake:"Using VWAP on timeframes longer than intraday — VWAP resets daily and loses meaning on higher timeframes.",proTip:"VWAP acts as dynamic support/resistance. Look for price retesting VWAP after a move away — it often provides a high-probability entry point."},support:{term:"Support Level",definition:"A price level where buying interest historically prevents the price from falling further.",whyItMatters:"Support zones attract buyers, potentially halting declines. The more times a level is tested, the more significant it becomes — until it breaks.",commonMistake:"Treating support as an exact price instead of a zone. Support is typically a range, not a single number.",proTip:"When support breaks, it often becomes resistance (role reversal). Watch for a retest of broken support as new resistance for confirmation."},resistance:{term:"Resistance Level",definition:"A price level where selling interest historically prevents the price from rising further.",whyItMatters:"Resistance zones attract sellers, potentially capping rallies. A clean breakout above resistance with volume is a strong signal.",commonMistake:"Selling exactly at resistance without waiting for confirmation — breakouts above resistance can lead to rapid price moves.",proTip:"Volume is key at resistance. A breakout on high volume is more reliable. Low-volume breakouts often fail and reverse back below."},volume:{term:"Volume Trend",definition:"The number of shares/contracts traded in a given period, showing participation and conviction.",whyItMatters:"Rising volume confirms trends. Falling volume during a move warns of potential weakness. Volume precedes price — unusual volume often signals upcoming moves.",commonMistake:"Ignoring volume and only watching price. A price move without volume support is like a boat without wind — unlikely to sustain.",proTip:"Look for volume spikes at key levels — high volume at support/resistance indicates strong interest and increases the significance of the level."},momentum:{term:"Momentum",definition:"The rate of change in price, measuring how fast and how far price is moving.",whyItMatters:"Strong momentum suggests conviction in the current move. Fading momentum warns of potential exhaustion and reversal.",commonMistake:`Chasing momentum after a large move — buying after a 10% rally because "it's going up" often leads to buying the top.`,proTip:"Momentum divergence (price making new highs but momentum indicator isn't) is one of the most reliable reversal warnings in technical analysis."},vol:{term:"Volatility",definition:"A statistical measure of the dispersion of returns — how much and how quickly price fluctuates.",whyItMatters:'High volatility = larger price swings = more risk and opportunity. Low volatility often precedes big moves (the "calm before the storm").',commonMistake:"Confusing volatility with direction. High volatility doesn't mean the price will go up or down — it means moves in either direction will be larger.",proTip:"Use ATR (Average True Range) to size your stop-losses proportionally to current volatility — tighter in calm markets, wider in volatile ones."},atr:{term:"ATR (Average True Range)",definition:"Measures average price range per candle, accounting for gaps. It quantifies how much an asset typically moves.",whyItMatters:"ATR helps set realistic stop-losses and take-profits based on actual market movement rather than arbitrary numbers.",commonMistake:"Using fixed-point stop-losses (e.g., always ₹10) regardless of the stock's volatility. A ₹10 stop on a ₹100 stock is very different from a ₹10 stop on a ₹2000 stock.",proTip:`A common approach: set stop-loss at 1.5–2× ATR from entry. This respects the asset's natural "breathing room" and reduces getting stopped out by normal noise.`},adx:{term:"ADX (Average Directional Index)",definition:"Measures the strength of a trend (not direction) on a scale of 0–100.",whyItMatters:"ADX > 25 → strong trend (use trend-following strategies). ADX < 20 → weak/no trend (use mean-reversion strategies).",commonMistake:"Thinking ADX tells you which direction to trade. ADX only measures trend strength — a rising ADX means the trend is getting stronger, whether bullish or bearish.",proTip:"Combine ADX with +DI/-DI: ADX > 25 with +DI > -DI = strong uptrend. ADX > 25 with -DI > +DI = strong downtrend."}};function Pb(t){const e=t.toLowerCase().replace(/[^a-z]/g,"");if(Xt[e])return Xt[e];for(const[r,n]of Object.entries(Xt))if(e.includes(r)||r.includes(e))return n}const Ea="algoinsight_learning_progress";function Fr(){try{return JSON.parse(localStorage.getItem(Ea)||"{}")}catch{return{}}}function Cb(t){const e=Fr(),r=t.toLowerCase().replace(/[^a-z]/g,""),n=Date.now();return e[r]||(e[r]={taps:0,firstTap:n,lastTap:n}),e[r].taps+=1,e[r].lastTap=n,localStorage.setItem(Ea,JSON.stringify(e)),e}function Nb(t){const e=Fr(),r=t.toLowerCase().replace(/[^a-z]/g,""),n=e[r];return n?n.taps<3:!0}function iu(){const t=Fr();return Object.keys(Xt).map(e=>{const r=t[e];return{term:e,label:Xt[e].term,taps:(r==null?void 0:r.taps)||0,mastered:((r==null?void 0:r.taps)||0)>=5}})}function au({loading:t,unlockedAchievements:e,unlockAchievement:r,streak:n}){const{user:s}=yt(),{trades:i,watchlist:a}=Gn(),{trades:o}=Kn(),c=b.useRef(!1),l=b.useRef(""),u=b.useMemo(()=>{var O,G;const p=I=>s?Aa(s.id,I):0,f=[...i.map(I=>({pnl:I.pnl,timestamp:I.timestamp})),...o.map(I=>({pnl:I.pnl,timestamp:I.timestamp}))].sort((I,U)=>I.timestamp-U.timestamp),h=new Set(a.filter(I=>{var U,j,$;return!((U=I.yahooSymbol)!=null&&U.endsWith(".NS"))&&!((j=I.yahooSymbol)!=null&&j.endsWith(".BO"))&&!(($=I.yahooSymbol)!=null&&$.startsWith("^"))}).map(I=>I.symbol)),w=new Set(a.filter(I=>{var U,j;return((U=I.yahooSymbol)==null?void 0:U.endsWith(".NS"))||((j=I.yahooSymbol)==null?void 0:j.endsWith(".BO"))}).map(I=>I.symbol)),y=I=>h.has(I)?!0:w.has(I)?!1:/^[A-Z]{1,5}$/.test(I),m=i.filter(I=>y(I.symbol)).length,g=i.length-m,T=o.length,x=(g>0?1:0)+(m>0?1:0)+(T>0?1:0),D=iu(),S=Fr();return{totalTrades:f.length,winningStreak:ou(f),totalProfit:f.reduce((I,U)=>I+(U.pnl||0),0),usMarketTrades:m,cryptoTrades:T,marketsTraded:x,aiInsightUses:p("ai_insight_uses"),backtestUses:p("backtest_uses"),watchlistCount:a.length,loginStreak:n.longestStreak,learningTermsMastered:D.filter(I=>I.mastered).length,learningTermsTotal:D.length,rsiTaps:((O=S.rsi)==null?void 0:O.taps)||0,emaTaps:((G=S.ema)==null?void 0:G.taps)||0,longTrades:i.filter(I=>I.side==="long"||I.side==="buy").length,shortTrades:i.filter(I=>I.side==="short"||I.side==="sell").length,drawingUses:p("drawing_uses"),indicatorUses:p("indicator_uses"),sipCount:p("sip_count"),strategyUses:p("strategy_uses"),exportUses:p("export_uses"),priceAlertCount:p("price_alert_count"),fullscreenUses:p("fullscreen_uses"),explainChartUses:p("explain_chart_uses"),stocksViewed:p("stocks_viewed_count"),missionsCompleted:p("missions_completed")}},[i,o,a,n.longestStreak,s]);b.useEffect(()=>{if(!s||t||c.current)return;const p=Xn.filter(h=>!e.includes(h.id)).filter(h=>su(h,u,!1).percent>=100).map(h=>h.id);if(p.length===0)return;const f=`${s.id}:${p.join("|")}`;l.current!==f&&(l.current=f,c.current=!0,(async()=>{try{for(const h of p)await r(h)}finally{c.current=!1}})())},[s,t,u,e,r])}function ou(t){let e=0,r=0;for(const n of t)n.pnl!=null&&(n.pnl>0?(r+=1,e=Math.max(e,r)):r=0);return e}/*! Capacitor: https://capacitorjs.com/ - MIT License */var Dt;(function(t){t.Unimplemented="UNIMPLEMENTED",t.Unavailable="UNAVAILABLE"})(Dt||(Dt={}));class un extends Error{constructor(e,r,n){super(e),this.message=e,this.code=r,this.data=n}}const cu=t=>{var e,r;return t!=null&&t.androidBridge?"android":!((r=(e=t==null?void 0:t.webkit)===null||e===void 0?void 0:e.messageHandlers)===null||r===void 0)&&r.bridge?"ios":"web"},lu=t=>{const e=t.CapacitorCustomPlatform||null,r=t.Capacitor||{},n=r.Plugins=r.Plugins||{},s=()=>e!==null?e.name:cu(t),i=()=>s()!=="web",a=p=>{const f=l.get(p);return!!(f!=null&&f.platforms.has(s())||o(p))},o=p=>{var f;return(f=r.PluginHeaders)===null||f===void 0?void 0:f.find(h=>h.name===p)},c=p=>t.console.error(p),l=new Map,u=(p,f={})=>{const h=l.get(p);if(h)return console.warn(`Capacitor plugin "${p}" already registered. Cannot register plugins twice.`),h.proxy;const w=s(),y=o(p);let m;const g=async()=>(!m&&w in f?m=typeof f[w]=="function"?m=await f[w]():m=f[w]:e!==null&&!m&&"web"in f&&(m=typeof f.web=="function"?m=await f.web():m=f.web),m),T=(I,U)=>{var j,$;if(y){const A=y==null?void 0:y.methods.find(F=>U===F.name);if(A)return A.rtype==="promise"?F=>r.nativePromise(p,U.toString(),F):(F,L)=>r.nativeCallback(p,U.toString(),F,L);if(I)return(j=I[U])===null||j===void 0?void 0:j.bind(I)}else{if(I)return($=I[U])===null||$===void 0?void 0:$.bind(I);throw new un(`"${p}" plugin is not implemented on ${w}`,Dt.Unimplemented)}},x=I=>{let U;const j=(...$)=>{const A=g().then(F=>{const L=T(F,I);if(L){const M=L(...$);return U=M==null?void 0:M.remove,M}else throw new un(`"${p}.${I}()" is not implemented on ${w}`,Dt.Unimplemented)});return I==="addListener"&&(A.remove=async()=>U()),A};return j.toString=()=>`${I.toString()}() { [capacitor code] }`,Object.defineProperty(j,"name",{value:I,writable:!1,configurable:!1}),j},D=x("addListener"),S=x("removeListener"),O=(I,U)=>{const j=D({eventName:I},U),$=async()=>{const F=await j;S({eventName:I,callbackId:F},U)},A=new Promise(F=>j.then(()=>F({remove:$})));return A.remove=async()=>{console.warn("Using addListener() without 'await' is deprecated."),await $()},A},G=new Proxy({},{get(I,U){switch(U){case"$$typeof":return;case"toJSON":return()=>({});case"addListener":return y?O:D;case"removeListener":return S;default:return x(U)}}});return n[p]=G,l.set(p,{name:p,proxy:G,platforms:new Set([...Object.keys(f),...y?[w]:[]])}),G};return r.convertFileSrc||(r.convertFileSrc=p=>p),r.getPlatform=s,r.handleError=c,r.isNativePlatform=i,r.isPluginAvailable=a,r.registerPlugin=u,r.Exception=un,r.DEBUG=!!r.DEBUG,r.isLoggingEnabled=!!r.isLoggingEnabled,r},du=t=>t.Capacitor=lu(t),de=du(typeof globalThis<"u"?globalThis:typeof self<"u"?self:typeof window<"u"?window:typeof global<"u"?global:{}),Nt=de.registerPlugin;class Yn{constructor(){this.listeners={},this.retainedEventArguments={},this.windowListeners={}}addListener(e,r){let n=!1;this.listeners[e]||(this.listeners[e]=[],n=!0),this.listeners[e].push(r);const i=this.windowListeners[e];i&&!i.registered&&this.addWindowListener(i),n&&this.sendRetainedArgumentsForEvent(e);const a=async()=>this.removeListener(e,r);return Promise.resolve({remove:a})}async removeAllListeners(){this.listeners={};for(const e in this.windowListeners)this.removeWindowListener(this.windowListeners[e]);this.windowListeners={}}notifyListeners(e,r,n){const s=this.listeners[e];if(!s){if(n){let i=this.retainedEventArguments[e];i||(i=[]),i.push(r),this.retainedEventArguments[e]=i}return}s.forEach(i=>i(r))}hasListeners(e){var r;return!!(!((r=this.listeners[e])===null||r===void 0)&&r.length)}registerWindowListener(e,r){this.windowListeners[r]={registered:!1,windowEventName:e,pluginEventName:r,handler:n=>{this.notifyListeners(r,n)}}}unimplemented(e="not implemented"){return new de.Exception(e,Dt.Unimplemented)}unavailable(e="not available"){return new de.Exception(e,Dt.Unavailable)}async removeListener(e,r){const n=this.listeners[e];if(!n)return;const s=n.indexOf(r);this.listeners[e].splice(s,1),this.listeners[e].length||this.removeWindowListener(this.windowListeners[e])}addWindowListener(e){window.addEventListener(e.windowEventName,e.handler),e.registered=!0}removeWindowListener(e){e&&(window.removeEventListener(e.windowEventName,e.handler),e.registered=!1)}sendRetainedArgumentsForEvent(e){const r=this.retainedEventArguments[e];r&&(delete this.retainedEventArguments[e],r.forEach(n=>{this.notifyListeners(e,n)}))}}const zs=t=>encodeURIComponent(t).replace(/%(2[346B]|5E|60|7C)/g,decodeURIComponent).replace(/[()]/g,escape),Gs=t=>t.replace(/(%[\dA-F]{2})+/gi,decodeURIComponent);class uu extends Yn{async getCookies(){const e=document.cookie,r={};return e.split(";").forEach(n=>{if(n.length<=0)return;let[s,i]=n.replace(/=/,"CAP_COOKIE").split("CAP_COOKIE");s=Gs(s).trim(),i=Gs(i).trim(),r[s]=i}),r}async setCookie(e){try{const r=zs(e.key),n=zs(e.value),s=e.expires?`; expires=${e.expires.replace("expires=","")}`:"",i=(e.path||"/").replace("path=",""),a=e.url!=null&&e.url.length>0?`domain=${e.url}`:"";document.cookie=`${r}=${n||""}${s}; path=${i}; ${a};`}catch(r){return Promise.reject(r)}}async deleteCookie(e){try{document.cookie=`${e.key}=; Max-Age=0`}catch(r){return Promise.reject(r)}}async clearCookies(){try{const e=document.cookie.split(";")||[];for(const r of e)document.cookie=r.replace(/^ +/,"").replace(/=.*/,`=;expires=${new Date().toUTCString()};path=/`)}catch(e){return Promise.reject(e)}}async clearAllCookies(){try{await this.clearCookies()}catch(e){return Promise.reject(e)}}}Nt("CapacitorCookies",{web:()=>new uu});const hu=async t=>new Promise((e,r)=>{const n=new FileReader;n.onload=()=>{const s=n.result;e(s.indexOf(",")>=0?s.split(",")[1]:s)},n.onerror=s=>r(s),n.readAsDataURL(t)}),pu=(t={})=>{const e=Object.keys(t);return Object.keys(t).map(s=>s.toLocaleLowerCase()).reduce((s,i,a)=>(s[i]=t[e[a]],s),{})},fu=(t,e=!0)=>t?Object.entries(t).reduce((n,s)=>{const[i,a]=s;let o,c;return Array.isArray(a)?(c="",a.forEach(l=>{o=e?encodeURIComponent(l):l,c+=`${i}=${o}&`}),c.slice(0,-1)):(o=e?encodeURIComponent(a):a,c=`${i}=${o}`),`${n}&${c}`},"").substr(1):null,mu=(t,e={})=>{const r=Object.assign({method:t.method||"GET",headers:t.headers},e),s=pu(t.headers)["content-type"]||"";if(typeof t.data=="string")r.body=t.data;else if(s.includes("application/x-www-form-urlencoded")){const i=new URLSearchParams;for(const[a,o]of Object.entries(t.data||{}))i.set(a,o);r.body=i.toString()}else if(s.includes("multipart/form-data")||t.data instanceof FormData){const i=new FormData;if(t.data instanceof FormData)t.data.forEach((o,c)=>{i.append(c,o)});else for(const o of Object.keys(t.data))i.append(o,t.data[o]);r.body=i;const a=new Headers(r.headers);a.delete("content-type"),r.headers=a}else(s.includes("application/json")||typeof t.data=="object")&&(r.body=JSON.stringify(t.data));return r};class gu extends Yn{async request(e){const r=mu(e,e.webFetchExtra),n=fu(e.params,e.shouldEncodeUrlParams),s=n?`${e.url}?${n}`:e.url,i=await fetch(s,r),a=i.headers.get("content-type")||"";let{responseType:o="text"}=i.ok?e:{};a.includes("application/json")&&(o="json");let c,l;switch(o){case"arraybuffer":case"blob":l=await i.blob(),c=await hu(l);break;case"json":c=await i.json();break;case"document":case"text":default:c=await i.text()}const u={};return i.headers.forEach((p,f)=>{u[f]=p}),{data:c,headers:u,status:i.status,url:i.url}}async get(e){return this.request(Object.assign(Object.assign({},e),{method:"GET"}))}async post(e){return this.request(Object.assign(Object.assign({},e),{method:"POST"}))}async put(e){return this.request(Object.assign(Object.assign({},e),{method:"PUT"}))}async patch(e){return this.request(Object.assign(Object.assign({},e),{method:"PATCH"}))}async delete(e){return this.request(Object.assign(Object.assign({},e),{method:"DELETE"}))}}Nt("CapacitorHttp",{web:()=>new gu});var Ks;(function(t){t.Dark="DARK",t.Light="LIGHT",t.Default="DEFAULT"})(Ks||(Ks={}));var Xs;(function(t){t.StatusBar="StatusBar",t.NavigationBar="NavigationBar"})(Xs||(Xs={}));class yu extends Yn{async setStyle(){this.unavailable("not available for web")}async setAnimation(){this.unavailable("not available for web")}async show(){this.unavailable("not available for web")}async hide(){this.unavailable("not available for web")}}Nt("SystemBars",{web:()=>new yu});const bu="linear-gradient(180deg, rgba(10, 14, 25, 0.94) 0%, rgba(8, 11, 20, 0.97) 100%)",wu="rgba(255, 255, 255, 0.07)",vu="0 10px 40px rgba(0,0,0,0.6), 0 0 0 0.5px rgba(255,255,255,0.04) inset";function _u({open:t,onClose:e,children:r,title:n,subtitle:s,icon:i,showClose:a=!0,maxWidth:o=360,bottomOffset:c=72,zIndex:l=8e3,centered:u=!1,className:p="",closeOnBackdrop:f=!0,swipeToClose:h=!0}){const w=b.useRef(null),y=b.useRef(null),m=b.useRef(0);b.useEffect(()=>{if(!t)return;const S=O=>{O.key==="Escape"&&e()};return window.addEventListener("keydown",S),()=>window.removeEventListener("keydown",S)},[t,e]);const g=b.useCallback(S=>{!h||u||(y.current=S.touches[0].clientY,m.current=0)},[u,h]),T=b.useCallback(S=>{if(!h||u||y.current===null)return;const O=S.touches[0].clientY-y.current;O<0||(m.current=O,w.current&&(w.current.style.transform=`translateY(${O}px)`,w.current.style.opacity=String(Math.max(.3,1-O/300))))},[u,h]),x=b.useCallback(()=>{!h||u||(m.current>80?e():w.current&&(w.current.style.transform="",w.current.style.opacity=""),y.current=null,m.current=0)},[u,e,h]);if(!t)return null;const D=u?{top:"50%",left:"50%",transform:"translate(-50%, -50%)"}:{bottom:c,left:"50%",transform:"translateX(-50%)"};return Ji.createPortal(d.jsxs(d.Fragment,{children:[d.jsx("div",{className:"fixed inset-0",style:{zIndex:l,background:"rgba(0, 0, 0, 0.55)",backdropFilter:"blur(4px)",WebkitBackdropFilter:"blur(4px)",animation:"gp-fade-in 200ms ease-out"},onClick:f?e:void 0}),d.jsxs("div",{ref:w,className:`fixed w-[92vw] flex flex-col ${p}`,style:{zIndex:l+1,maxWidth:o,...D,background:bu,backdropFilter:"blur(25px) saturate(140%)",WebkitBackdropFilter:"blur(25px) saturate(140%)",border:`1px solid ${wu}`,borderRadius:22,boxShadow:vu,animation:u?"gp-scale-in 250ms cubic-bezier(0.16, 1, 0.3, 1)":"gp-slide-up 250ms cubic-bezier(0.16, 1, 0.3, 1)"},onClick:S=>S.stopPropagation(),onTouchStart:g,onTouchMove:T,onTouchEnd:x,children:[!u&&d.jsx("div",{className:"flex justify-center pt-2.5 pb-1 flex-shrink-0",children:d.jsx("div",{className:"w-8 h-[3px] rounded-full",style:{background:"rgba(255,255,255,0.12)"}})}),(n||a)&&d.jsxs("div",{className:"flex items-start gap-3 px-5 pt-3 pb-1",children:[i&&d.jsx("div",{className:"w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5",style:{background:"rgba(255, 255, 255, 0.04)",border:"1px solid rgba(255, 255, 255, 0.06)"},children:i}),d.jsxs("div",{className:"flex-1 min-w-0 pt-0.5",children:[n&&d.jsx("h3",{className:"text-[14px] font-semibold text-foreground tracking-tight leading-tight",children:n}),s&&d.jsx("p",{className:"text-[11px] leading-snug mt-1",style:{color:"rgba(255,255,255,0.45)"},children:s})]}),a&&d.jsx("button",{onClick:e,className:"w-7 h-7 rounded-lg flex items-center justify-center active:scale-90 transition-all flex-shrink-0",style:{color:"rgba(255,255,255,0.3)"},"aria-label":"Close",children:d.jsx(la,{className:"w-3.5 h-3.5"})})]}),d.jsx("div",{className:"px-5 pb-5 pt-2",children:r})]}),d.jsx("style",{children:`
        @keyframes gp-fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes gp-slide-up {
          from { opacity: 0; transform: translateX(-50%) translateY(24px) scale(0.97); }
          to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
        }
        @keyframes gp-scale-in {
          from { opacity: 0; transform: translate(-50%, -50%) scale(0.95); }
          to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
        }
      `})]}),document.body)}function Ob({children:t,onClick:e,disabled:r,variant:n="primary",className:s=""}){const i="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-[13px] font-semibold transition-all active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed",a={primary:"text-white",ghost:"text-foreground/50 hover:text-foreground/70",danger:"text-loss bg-loss/8 border border-loss/15"},o=n==="primary"?{background:"linear-gradient(135deg, hsl(var(--primary)), hsl(199 89% 48%))",boxShadow:"0 4px 20px -4px hsl(var(--primary) / 0.35)"}:void 0;return d.jsx("button",{onClick:e,disabled:r,className:`${i} ${a[n]} ${s}`,style:o,children:t})}async function Tu(t="medium"){if(de.isNativePlatform())try{const{Haptics:e,ImpactStyle:r}=await N(async()=>{const{Haptics:s,ImpactStyle:i}=await import("./index-Bb1-Itr2.js");return{Haptics:s,ImpactStyle:i}},__vite__mapDeps([6,1,2,3,4,5]),import.meta.url),n=t==="heavy"?r.Heavy:t==="light"?r.Light:r.Medium;await e.impact({style:n})}catch{}}function Su({event:t,onDismiss:e}){var a,o,c;if(b.useEffect(()=>{if(!t)return;Tu(t.type==="level_up"?"heavy":"medium");const l=setTimeout(e,4e3);return()=>clearTimeout(l)},[t,e]),!t)return null;const r=t.type==="level_up",n=t.type==="mission_complete",s=r?d.jsx(Vl,{className:"w-5 h-5 text-primary",fill:"currentColor"}):n?d.jsx($l,{className:"w-5 h-5 text-primary"}):d.jsx(Wl,{className:"w-5 h-5 text-primary"}),i=r?"Level Up":n?"Mission Complete":"Achievement Unlocked";return d.jsx(_u,{open:!0,onClose:e,centered:!0,maxWidth:320,showClose:!1,closeOnBackdrop:!1,swipeToClose:!1,zIndex:9500,children:d.jsxs("div",{className:"text-center py-2",children:[d.jsxs("div",{className:"mx-auto mb-3 w-14 h-14 rounded-2xl flex items-center justify-center relative",style:{background:"linear-gradient(135deg, hsl(var(--primary) / 0.2), hsl(var(--primary) / 0.05))",border:"1px solid hsl(var(--primary) / 0.25)",boxShadow:"0 0 24px -4px hsl(var(--primary) / 0.35)"},children:[s,d.jsx(Bl,{className:"absolute -top-1 -right-1 w-3 h-3 text-primary/50 animate-pulse"})]}),d.jsx("p",{className:"text-[9px] uppercase tracking-[0.2em] text-primary font-bold mb-1",children:i}),r?d.jsxs(d.Fragment,{children:[d.jsxs("p",{className:"text-3xl font-extrabold text-foreground mb-0.5",children:["Level ",t.level]}),t.milestone&&d.jsx("p",{className:"text-[11px] text-foreground/50 font-medium",children:t.milestone})]}):n?d.jsxs(d.Fragment,{children:[d.jsx("p",{className:"text-base font-bold text-foreground",children:t.missionTitle}),d.jsxs("div",{className:"mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-bold",style:{background:"hsl(var(--primary) / 0.12)",color:"hsl(var(--primary))"},children:["+",t.xpGained," XP"]})]}):d.jsxs(d.Fragment,{children:[d.jsx("p",{className:"text-base font-bold text-foreground",children:(a=t.achievement)==null?void 0:a.title}),d.jsx("p",{className:"text-[11px] text-foreground/50 mt-0.5",children:(o=t.achievement)==null?void 0:o.description}),d.jsxs("div",{className:"mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-bold",style:{background:"hsl(var(--primary) / 0.12)",color:"hsl(var(--primary))"},children:["+",(c=t.achievement)==null?void 0:c.xpReward," XP"]})]}),d.jsx("div",{className:"mt-3 h-1 rounded-full overflow-hidden",style:{background:"rgba(255,255,255,0.06)"},children:d.jsx("div",{className:"h-full rounded-full animate-[grow_1s_ease-out_forwards]",style:{width:"100%",background:"linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.5))"}})}),d.jsx("button",{onClick:e,className:"mt-3 text-[10px] text-foreground/30 hover:text-foreground/60 transition-colors",children:"Tap to dismiss"})]})})}function Iu({event:t,onDismiss:e}){const[r,n]=b.useState(!1);return b.useEffect(()=>{if(!t)return;n(!0);const s=setTimeout(()=>{n(!1),setTimeout(e,300)},1800);return()=>clearTimeout(s)},[t,e]),!t||!r?null:d.jsxs("div",{className:"fixed top-16 right-4 z-[250] animate-fade-in pointer-events-none",children:[d.jsxs("div",{className:"flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold",style:{background:"linear-gradient(135deg, hsl(172 66% 50% / 0.2), hsl(190 70% 50% / 0.15))",border:"1px solid hsl(172 66% 50% / 0.3)",color:"hsl(172 66% 60%)",boxShadow:"0 4px 20px hsl(172 66% 50% / 0.2)",animation:"floatUp 2s ease-out forwards"},children:[d.jsx(Hn,{className:"w-3.5 h-3.5",fill:"currentColor"}),"+",t.amount," XP"]}),d.jsx("style",{children:`
        @keyframes floatUp {
          0% { opacity: 0; transform: translateY(10px) scale(0.9); }
          15% { opacity: 1; transform: translateY(0) scale(1); }
          80% { opacity: 1; transform: translateY(-8px) scale(1); }
          100% { opacity: 0; transform: translateY(-20px) scale(0.95); }
        }
      `})]})}const ka=b.createContext(null);function Au({children:t}){const e=ru();return au(e),d.jsxs(ka.Provider,{value:e,children:[t,d.jsx(Su,{event:e.celebration,onDismiss:e.dismissCelebration}),d.jsx(Iu,{event:e.xpGainEvent,onDismiss:e.dismissXPGain})]})}function Ub(){const t=b.useContext(ka);if(!t)throw new Error("useGamificationContext must be used within GamificationProvider");return t}const Nn=Nt("App",{web:()=>N(()=>import("./web-DwmaduMA.js"),__vite__mapDeps([7,1,2,3,4,5]),import.meta.url).then(t=>new t.AppWeb)}),Eu=Object.freeze(Object.defineProperty({__proto__:null,App:Nn},Symbol.toStringTag,{value:"Module"})),ku="com.algo.insight",xu="auth/callback",Cr=()=>de.isNativePlatform();async function Ru(){var t;try{const{FirebaseAuthentication:e}=await N(async()=>{const{FirebaseAuthentication:i}=await import("./index-DnIqVgF7.js");return{FirebaseAuthentication:i}},__vite__mapDeps([8,1,2,3,4,5]),import.meta.url),n=(t=(await e.signInWithGoogle()).credential)==null?void 0:t.idToken;if(!n)throw new Error("No ID token returned from Google Sign-In");const{error:s}=await E.auth.signInWithIdToken({provider:"google",token:n});if(s)throw s;return console.log("[CapacitorAuth] Native Google sign-in successful"),{}}catch(e){return console.error("[CapacitorAuth] Native Google sign-in error:",e),{error:e instanceof Error?e:new Error(String(e))}}}async function Du(){if(Cr())try{const{FirebaseAuthentication:t}=await N(async()=>{const{FirebaseAuthentication:e}=await import("./index-DnIqVgF7.js");return{FirebaseAuthentication:e}},__vite__mapDeps([8,1,2,3,4,5]),import.meta.url);console.log("[CapacitorAuth] FirebaseAuthentication ready")}catch(t){console.warn("[CapacitorAuth] FirebaseAuthentication init failed (expected on web):",t)}}function Pu(t){Cr()&&(Nn.addListener("appUrlOpen",async({url:e})=>{var i;if(console.log("[CapacitorAuth] appUrlOpen:",e),!e.startsWith(`${ku}://${xu}`))return;let r=null,n=null;const s=e.split("#")[1];if(s){const a=new URLSearchParams(s);r=a.get("access_token"),n=a.get("refresh_token")}if(!r||!n){const a=(i=e.split("?")[1])==null?void 0:i.split("#")[0];if(a){const o=new URLSearchParams(a);r=r||o.get("access_token"),n=n||o.get("refresh_token")}}if(r&&n)try{await E.auth.setSession({access_token:r,refresh_token:n}),console.log("[CapacitorAuth] Session set from deep link"),t==null||t()}catch(a){console.error("[CapacitorAuth] Failed to set session from deep link",a)}}),Nn.addListener("resume",async()=>{try{const{data:e}=await E.auth.getSession();e.session&&(t==null||t())}catch{}}))}/**
 * @license
 * Copyright 2025 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Cu=()=>{};var Ys={};/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const xa=function(t){const e=[];let r=0;for(let n=0;n<t.length;n++){let s=t.charCodeAt(n);s<128?e[r++]=s:s<2048?(e[r++]=s>>6|192,e[r++]=s&63|128):(s&64512)===55296&&n+1<t.length&&(t.charCodeAt(n+1)&64512)===56320?(s=65536+((s&1023)<<10)+(t.charCodeAt(++n)&1023),e[r++]=s>>18|240,e[r++]=s>>12&63|128,e[r++]=s>>6&63|128,e[r++]=s&63|128):(e[r++]=s>>12|224,e[r++]=s>>6&63|128,e[r++]=s&63|128)}return e},Nu=function(t){const e=[];let r=0,n=0;for(;r<t.length;){const s=t[r++];if(s<128)e[n++]=String.fromCharCode(s);else if(s>191&&s<224){const i=t[r++];e[n++]=String.fromCharCode((s&31)<<6|i&63)}else if(s>239&&s<365){const i=t[r++],a=t[r++],o=t[r++],c=((s&7)<<18|(i&63)<<12|(a&63)<<6|o&63)-65536;e[n++]=String.fromCharCode(55296+(c>>10)),e[n++]=String.fromCharCode(56320+(c&1023))}else{const i=t[r++],a=t[r++];e[n++]=String.fromCharCode((s&15)<<12|(i&63)<<6|a&63)}}return e.join("")},Ra={byteToCharMap_:null,charToByteMap_:null,byteToCharMapWebSafe_:null,charToByteMapWebSafe_:null,ENCODED_VALS_BASE:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",get ENCODED_VALS(){return this.ENCODED_VALS_BASE+"+/="},get ENCODED_VALS_WEBSAFE(){return this.ENCODED_VALS_BASE+"-_."},HAS_NATIVE_SUPPORT:typeof atob=="function",encodeByteArray(t,e){if(!Array.isArray(t))throw Error("encodeByteArray takes an array as a parameter");this.init_();const r=e?this.byteToCharMapWebSafe_:this.byteToCharMap_,n=[];for(let s=0;s<t.length;s+=3){const i=t[s],a=s+1<t.length,o=a?t[s+1]:0,c=s+2<t.length,l=c?t[s+2]:0,u=i>>2,p=(i&3)<<4|o>>4;let f=(o&15)<<2|l>>6,h=l&63;c||(h=64,a||(f=64)),n.push(r[u],r[p],r[f],r[h])}return n.join("")},encodeString(t,e){return this.HAS_NATIVE_SUPPORT&&!e?btoa(t):this.encodeByteArray(xa(t),e)},decodeString(t,e){return this.HAS_NATIVE_SUPPORT&&!e?atob(t):Nu(this.decodeStringToByteArray(t,e))},decodeStringToByteArray(t,e){this.init_();const r=e?this.charToByteMapWebSafe_:this.charToByteMap_,n=[];for(let s=0;s<t.length;){const i=r[t.charAt(s++)],o=s<t.length?r[t.charAt(s)]:0;++s;const l=s<t.length?r[t.charAt(s)]:64;++s;const p=s<t.length?r[t.charAt(s)]:64;if(++s,i==null||o==null||l==null||p==null)throw new Ou;const f=i<<2|o>>4;if(n.push(f),l!==64){const h=o<<4&240|l>>2;if(n.push(h),p!==64){const w=l<<6&192|p;n.push(w)}}}return n},init_(){if(!this.byteToCharMap_){this.byteToCharMap_={},this.charToByteMap_={},this.byteToCharMapWebSafe_={},this.charToByteMapWebSafe_={};for(let t=0;t<this.ENCODED_VALS.length;t++)this.byteToCharMap_[t]=this.ENCODED_VALS.charAt(t),this.charToByteMap_[this.byteToCharMap_[t]]=t,this.byteToCharMapWebSafe_[t]=this.ENCODED_VALS_WEBSAFE.charAt(t),this.charToByteMapWebSafe_[this.byteToCharMapWebSafe_[t]]=t,t>=this.ENCODED_VALS_BASE.length&&(this.charToByteMap_[this.ENCODED_VALS_WEBSAFE.charAt(t)]=t,this.charToByteMapWebSafe_[this.ENCODED_VALS.charAt(t)]=t)}}};class Ou extends Error{constructor(){super(...arguments),this.name="DecodeBase64StringError"}}const Uu=function(t){const e=xa(t);return Ra.encodeByteArray(e,!0)},Da=function(t){return Uu(t).replace(/\./g,"")},Pa=function(t){try{return Ra.decodeString(t,!0)}catch(e){console.error("base64Decode failed: ",e)}return null};/**
 * @license
 * Copyright 2022 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Lu(){if(typeof self<"u")return self;if(typeof window<"u")return window;if(typeof global<"u")return global;throw new Error("Unable to locate global object.")}/**
 * @license
 * Copyright 2022 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Mu=()=>Lu().__FIREBASE_DEFAULTS__,ju=()=>{if(typeof process>"u"||typeof Ys>"u")return;const t=Ys.__FIREBASE_DEFAULTS__;if(t)return JSON.parse(t)},Fu=()=>{if(typeof document>"u")return;let t;try{t=document.cookie.match(/__FIREBASE_DEFAULTS__=([^;]+)/)}catch{return}const e=t&&Pa(t[1]);return e&&JSON.parse(e)},Jn=()=>{try{return Cu()||Mu()||ju()||Fu()}catch(t){console.info(`Unable to get __FIREBASE_DEFAULTS__ due to: ${t}`);return}},Bu=t=>{var e,r;return(r=(e=Jn())==null?void 0:e.emulatorHosts)==null?void 0:r[t]},Ca=()=>{var t;return(t=Jn())==null?void 0:t.config},Na=t=>{var e;return(e=Jn())==null?void 0:e[`_${t}`]};/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Vu{constructor(){this.reject=()=>{},this.resolve=()=>{},this.promise=new Promise((e,r)=>{this.resolve=e,this.reject=r})}wrapCallback(e){return(r,n)=>{r?this.reject(r):this.resolve(n),typeof e=="function"&&(this.promise.catch(()=>{}),e.length===1?e(r):e(r,n))}}}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ge(){return typeof navigator<"u"&&typeof navigator.userAgent=="string"?navigator.userAgent:""}function $u(){return typeof window<"u"&&!!(window.cordova||window.phonegap||window.PhoneGap)&&/ios|iphone|ipod|ipad|android|blackberry|iemobile/i.test(ge())}function qu(){return typeof navigator<"u"&&navigator.userAgent==="Cloudflare-Workers"}function Wu(){const t=typeof chrome=="object"?chrome.runtime:typeof browser=="object"?browser.runtime:void 0;return typeof t=="object"&&t.id!==void 0}function Hu(){return typeof navigator=="object"&&navigator.product==="ReactNative"}function zu(){const t=ge();return t.indexOf("MSIE ")>=0||t.indexOf("Trident/")>=0}function Oa(){try{return typeof indexedDB=="object"}catch{return!1}}function Ua(){return new Promise((t,e)=>{try{let r=!0;const n="validate-browser-context-for-indexeddb-analytics-module",s=self.indexedDB.open(n);s.onsuccess=()=>{s.result.close(),r||self.indexedDB.deleteDatabase(n),t(!0)},s.onupgradeneeded=()=>{r=!1},s.onerror=()=>{var i;e(((i=s.error)==null?void 0:i.message)||"")}}catch(r){e(r)}})}function Gu(){return!(typeof navigator>"u"||!navigator.cookieEnabled)}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Ku="FirebaseError";class We extends Error{constructor(e,r,n){super(r),this.code=e,this.customData=n,this.name=Ku,Object.setPrototypeOf(this,We.prototype),Error.captureStackTrace&&Error.captureStackTrace(this,bt.prototype.create)}}class bt{constructor(e,r,n){this.service=e,this.serviceName=r,this.errors=n}create(e,...r){const n=r[0]||{},s=`${this.service}/${e}`,i=this.errors[e],a=i?Xu(i,n):"Error",o=`${this.serviceName}: ${a} (${s}).`;return new We(s,o,n)}}function Xu(t,e){return t.replace(Yu,(r,n)=>{const s=e[n];return s!=null?String(s):`<${n}?>`})}const Yu=/\{\$([^}]+)}/g;function Ju(t){for(const e in t)if(Object.prototype.hasOwnProperty.call(t,e))return!1;return!0}function Pt(t,e){if(t===e)return!0;const r=Object.keys(t),n=Object.keys(e);for(const s of r){if(!n.includes(s))return!1;const i=t[s],a=e[s];if(Js(i)&&Js(a)){if(!Pt(i,a))return!1}else if(i!==a)return!1}for(const s of n)if(!r.includes(s))return!1;return!0}function Js(t){return t!==null&&typeof t=="object"}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ot(t){const e=[];for(const[r,n]of Object.entries(t))Array.isArray(n)?n.forEach(s=>{e.push(encodeURIComponent(r)+"="+encodeURIComponent(s))}):e.push(encodeURIComponent(r)+"="+encodeURIComponent(n));return e.length?"&"+e.join("&"):""}function Ht(t){const e={};return t.replace(/^\?/,"").split("&").forEach(n=>{if(n){const[s,i]=n.split("=");e[decodeURIComponent(s)]=decodeURIComponent(i)}}),e}function zt(t){const e=t.indexOf("?");if(!e)return"";const r=t.indexOf("#",e);return t.substring(e,r>0?r:void 0)}function Zu(t,e){const r=new Qu(t,e);return r.subscribe.bind(r)}class Qu{constructor(e,r){this.observers=[],this.unsubscribes=[],this.observerCount=0,this.task=Promise.resolve(),this.finalized=!1,this.onNoObservers=r,this.task.then(()=>{e(this)}).catch(n=>{this.error(n)})}next(e){this.forEachObserver(r=>{r.next(e)})}error(e){this.forEachObserver(r=>{r.error(e)}),this.close(e)}complete(){this.forEachObserver(e=>{e.complete()}),this.close()}subscribe(e,r,n){let s;if(e===void 0&&r===void 0&&n===void 0)throw new Error("Missing Observer.");eh(e,["next","error","complete"])?s=e:s={next:e,error:r,complete:n},s.next===void 0&&(s.next=hn),s.error===void 0&&(s.error=hn),s.complete===void 0&&(s.complete=hn);const i=this.unsubscribeOne.bind(this,this.observers.length);return this.finalized&&this.task.then(()=>{try{this.finalError?s.error(this.finalError):s.complete()}catch{}}),this.observers.push(s),i}unsubscribeOne(e){this.observers===void 0||this.observers[e]===void 0||(delete this.observers[e],this.observerCount-=1,this.observerCount===0&&this.onNoObservers!==void 0&&this.onNoObservers(this))}forEachObserver(e){if(!this.finalized)for(let r=0;r<this.observers.length;r++)this.sendOne(r,e)}sendOne(e,r){this.task.then(()=>{if(this.observers!==void 0&&this.observers[e]!==void 0)try{r(this.observers[e])}catch(n){typeof console<"u"&&console.error&&console.error(n)}})}close(e){this.finalized||(this.finalized=!0,e!==void 0&&(this.finalError=e),this.task.then(()=>{this.observers=void 0,this.onNoObservers=void 0}))}}function eh(t,e){if(typeof t!="object"||t===null)return!1;for(const r of e)if(r in t&&typeof t[r]=="function")return!0;return!1}function hn(){}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const th=1e3,rh=2,nh=4*60*60*1e3,sh=.5;function Lb(t,e=th,r=rh){const n=e*Math.pow(r,t),s=Math.round(sh*n*(Math.random()-.5)*2);return Math.min(nh,n+s)}/**
 * @license
 * Copyright 2021 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function W(t){return t&&t._delegate?t._delegate:t}/**
 * @license
 * Copyright 2025 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Zn(t){try{return(t.startsWith("http://")||t.startsWith("https://")?new URL(t).hostname:t).endsWith(".cloudworkstations.dev")}catch{return!1}}async function ih(t){return(await fetch(t,{credentials:"include"})).ok}class Pe{constructor(e,r,n){this.name=e,this.instanceFactory=r,this.type=n,this.multipleInstances=!1,this.serviceProps={},this.instantiationMode="LAZY",this.onInstanceCreated=null}setInstantiationMode(e){return this.instantiationMode=e,this}setMultipleInstances(e){return this.multipleInstances=e,this}setServiceProps(e){return this.serviceProps=e,this}setInstanceCreatedCallback(e){return this.onInstanceCreated=e,this}}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const ot="[DEFAULT]";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class ah{constructor(e,r){this.name=e,this.container=r,this.component=null,this.instances=new Map,this.instancesDeferred=new Map,this.instancesOptions=new Map,this.onInitCallbacks=new Map}get(e){const r=this.normalizeInstanceIdentifier(e);if(!this.instancesDeferred.has(r)){const n=new Vu;if(this.instancesDeferred.set(r,n),this.isInitialized(r)||this.shouldAutoInitialize())try{const s=this.getOrInitializeService({instanceIdentifier:r});s&&n.resolve(s)}catch{}}return this.instancesDeferred.get(r).promise}getImmediate(e){const r=this.normalizeInstanceIdentifier(e==null?void 0:e.identifier),n=(e==null?void 0:e.optional)??!1;if(this.isInitialized(r)||this.shouldAutoInitialize())try{return this.getOrInitializeService({instanceIdentifier:r})}catch(s){if(n)return null;throw s}else{if(n)return null;throw Error(`Service ${this.name} is not available`)}}getComponent(){return this.component}setComponent(e){if(e.name!==this.name)throw Error(`Mismatching Component ${e.name} for Provider ${this.name}.`);if(this.component)throw Error(`Component for ${this.name} has already been provided`);if(this.component=e,!!this.shouldAutoInitialize()){if(ch(e))try{this.getOrInitializeService({instanceIdentifier:ot})}catch{}for(const[r,n]of this.instancesDeferred.entries()){const s=this.normalizeInstanceIdentifier(r);try{const i=this.getOrInitializeService({instanceIdentifier:s});n.resolve(i)}catch{}}}}clearInstance(e=ot){this.instancesDeferred.delete(e),this.instancesOptions.delete(e),this.instances.delete(e)}async delete(){const e=Array.from(this.instances.values());await Promise.all([...e.filter(r=>"INTERNAL"in r).map(r=>r.INTERNAL.delete()),...e.filter(r=>"_delete"in r).map(r=>r._delete())])}isComponentSet(){return this.component!=null}isInitialized(e=ot){return this.instances.has(e)}getOptions(e=ot){return this.instancesOptions.get(e)||{}}initialize(e={}){const{options:r={}}=e,n=this.normalizeInstanceIdentifier(e.instanceIdentifier);if(this.isInitialized(n))throw Error(`${this.name}(${n}) has already been initialized`);if(!this.isComponentSet())throw Error(`Component ${this.name} has not been registered yet`);const s=this.getOrInitializeService({instanceIdentifier:n,options:r});for(const[i,a]of this.instancesDeferred.entries()){const o=this.normalizeInstanceIdentifier(i);n===o&&a.resolve(s)}return s}onInit(e,r){const n=this.normalizeInstanceIdentifier(r),s=this.onInitCallbacks.get(n)??new Set;s.add(e),this.onInitCallbacks.set(n,s);const i=this.instances.get(n);return i&&e(i,n),()=>{s.delete(e)}}invokeOnInitCallbacks(e,r){const n=this.onInitCallbacks.get(r);if(n)for(const s of n)try{s(e,r)}catch{}}getOrInitializeService({instanceIdentifier:e,options:r={}}){let n=this.instances.get(e);if(!n&&this.component&&(n=this.component.instanceFactory(this.container,{instanceIdentifier:oh(e),options:r}),this.instances.set(e,n),this.instancesOptions.set(e,r),this.invokeOnInitCallbacks(n,e),this.component.onInstanceCreated))try{this.component.onInstanceCreated(this.container,e,n)}catch{}return n||null}normalizeInstanceIdentifier(e=ot){return this.component?this.component.multipleInstances?e:ot:e}shouldAutoInitialize(){return!!this.component&&this.component.instantiationMode!=="EXPLICIT"}}function oh(t){return t===ot?void 0:t}function ch(t){return t.instantiationMode==="EAGER"}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class lh{constructor(e){this.name=e,this.providers=new Map}addComponent(e){const r=this.getProvider(e.name);if(r.isComponentSet())throw new Error(`Component ${e.name} has already been registered with ${this.name}`);r.setComponent(e)}addOrOverwriteComponent(e){this.getProvider(e.name).isComponentSet()&&this.providers.delete(e.name),this.addComponent(e)}getProvider(e){if(this.providers.has(e))return this.providers.get(e);const r=new ah(e,this);return this.providers.set(e,r),r}getProviders(){return Array.from(this.providers.values())}}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */var z;(function(t){t[t.DEBUG=0]="DEBUG",t[t.VERBOSE=1]="VERBOSE",t[t.INFO=2]="INFO",t[t.WARN=3]="WARN",t[t.ERROR=4]="ERROR",t[t.SILENT=5]="SILENT"})(z||(z={}));const dh={debug:z.DEBUG,verbose:z.VERBOSE,info:z.INFO,warn:z.WARN,error:z.ERROR,silent:z.SILENT},uh=z.INFO,hh={[z.DEBUG]:"log",[z.VERBOSE]:"log",[z.INFO]:"info",[z.WARN]:"warn",[z.ERROR]:"error"},ph=(t,e,...r)=>{if(e<t.logLevel)return;const n=new Date().toISOString(),s=hh[e];if(s)console[s](`[${n}]  ${t.name}:`,...r);else throw new Error(`Attempted to log a message with an invalid logType (value: ${e})`)};class La{constructor(e){this.name=e,this._logLevel=uh,this._logHandler=ph,this._userLogHandler=null}get logLevel(){return this._logLevel}set logLevel(e){if(!(e in z))throw new TypeError(`Invalid value "${e}" assigned to \`logLevel\``);this._logLevel=e}setLogLevel(e){this._logLevel=typeof e=="string"?dh[e]:e}get logHandler(){return this._logHandler}set logHandler(e){if(typeof e!="function")throw new TypeError("Value assigned to `logHandler` must be a function");this._logHandler=e}get userLogHandler(){return this._userLogHandler}set userLogHandler(e){this._userLogHandler=e}debug(...e){this._userLogHandler&&this._userLogHandler(this,z.DEBUG,...e),this._logHandler(this,z.DEBUG,...e)}log(...e){this._userLogHandler&&this._userLogHandler(this,z.VERBOSE,...e),this._logHandler(this,z.VERBOSE,...e)}info(...e){this._userLogHandler&&this._userLogHandler(this,z.INFO,...e),this._logHandler(this,z.INFO,...e)}warn(...e){this._userLogHandler&&this._userLogHandler(this,z.WARN,...e),this._logHandler(this,z.WARN,...e)}error(...e){this._userLogHandler&&this._userLogHandler(this,z.ERROR,...e),this._logHandler(this,z.ERROR,...e)}}const fh=(t,e)=>e.some(r=>t instanceof r);let Zs,Qs;function mh(){return Zs||(Zs=[IDBDatabase,IDBObjectStore,IDBIndex,IDBCursor,IDBTransaction])}function gh(){return Qs||(Qs=[IDBCursor.prototype.advance,IDBCursor.prototype.continue,IDBCursor.prototype.continuePrimaryKey])}const Ma=new WeakMap,On=new WeakMap,ja=new WeakMap,pn=new WeakMap,Qn=new WeakMap;function yh(t){const e=new Promise((r,n)=>{const s=()=>{t.removeEventListener("success",i),t.removeEventListener("error",a)},i=()=>{r(je(t.result)),s()},a=()=>{n(t.error),s()};t.addEventListener("success",i),t.addEventListener("error",a)});return e.then(r=>{r instanceof IDBCursor&&Ma.set(r,t)}).catch(()=>{}),Qn.set(e,t),e}function bh(t){if(On.has(t))return;const e=new Promise((r,n)=>{const s=()=>{t.removeEventListener("complete",i),t.removeEventListener("error",a),t.removeEventListener("abort",a)},i=()=>{r(),s()},a=()=>{n(t.error||new DOMException("AbortError","AbortError")),s()};t.addEventListener("complete",i),t.addEventListener("error",a),t.addEventListener("abort",a)});On.set(t,e)}let Un={get(t,e,r){if(t instanceof IDBTransaction){if(e==="done")return On.get(t);if(e==="objectStoreNames")return t.objectStoreNames||ja.get(t);if(e==="store")return r.objectStoreNames[1]?void 0:r.objectStore(r.objectStoreNames[0])}return je(t[e])},set(t,e,r){return t[e]=r,!0},has(t,e){return t instanceof IDBTransaction&&(e==="done"||e==="store")?!0:e in t}};function wh(t){Un=t(Un)}function vh(t){return t===IDBDatabase.prototype.transaction&&!("objectStoreNames"in IDBTransaction.prototype)?function(e,...r){const n=t.call(fn(this),e,...r);return ja.set(n,e.sort?e.sort():[e]),je(n)}:gh().includes(t)?function(...e){return t.apply(fn(this),e),je(Ma.get(this))}:function(...e){return je(t.apply(fn(this),e))}}function _h(t){return typeof t=="function"?vh(t):(t instanceof IDBTransaction&&bh(t),fh(t,mh())?new Proxy(t,Un):t)}function je(t){if(t instanceof IDBRequest)return yh(t);if(pn.has(t))return pn.get(t);const e=_h(t);return e!==t&&(pn.set(t,e),Qn.set(e,t)),e}const fn=t=>Qn.get(t);function Br(t,e,{blocked:r,upgrade:n,blocking:s,terminated:i}={}){const a=indexedDB.open(t,e),o=je(a);return n&&a.addEventListener("upgradeneeded",c=>{n(je(a.result),c.oldVersion,c.newVersion,je(a.transaction),c)}),r&&a.addEventListener("blocked",c=>r(c.oldVersion,c.newVersion,c)),o.then(c=>{i&&c.addEventListener("close",()=>i()),s&&c.addEventListener("versionchange",l=>s(l.oldVersion,l.newVersion,l))}).catch(()=>{}),o}function mn(t,{blocked:e}={}){const r=indexedDB.deleteDatabase(t);return e&&r.addEventListener("blocked",n=>e(n.oldVersion,n)),je(r).then(()=>{})}const Th=["get","getKey","getAll","getAllKeys","count"],Sh=["put","add","delete","clear"],gn=new Map;function ei(t,e){if(!(t instanceof IDBDatabase&&!(e in t)&&typeof e=="string"))return;if(gn.get(e))return gn.get(e);const r=e.replace(/FromIndex$/,""),n=e!==r,s=Sh.includes(r);if(!(r in(n?IDBIndex:IDBObjectStore).prototype)||!(s||Th.includes(r)))return;const i=async function(a,...o){const c=this.transaction(a,s?"readwrite":"readonly");let l=c.store;return n&&(l=l.index(o.shift())),(await Promise.all([l[r](...o),s&&c.done]))[0]};return gn.set(e,i),i}wh(t=>({...t,get:(e,r,n)=>ei(e,r)||t.get(e,r,n),has:(e,r)=>!!ei(e,r)||t.has(e,r)}));/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ih{constructor(e){this.container=e}getPlatformInfoString(){return this.container.getProviders().map(r=>{if(Ah(r)){const n=r.getImmediate();return`${n.library}/${n.version}`}else return null}).filter(r=>r).join(" ")}}function Ah(t){const e=t.getComponent();return(e==null?void 0:e.type)==="VERSION"}const Ln="@firebase/app",ti="0.14.11";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Fe=new La("@firebase/app"),Eh="@firebase/app-compat",kh="@firebase/analytics-compat",xh="@firebase/analytics",Rh="@firebase/app-check-compat",Dh="@firebase/app-check",Ph="@firebase/auth",Ch="@firebase/auth-compat",Nh="@firebase/database",Oh="@firebase/data-connect",Uh="@firebase/database-compat",Lh="@firebase/functions",Mh="@firebase/functions-compat",jh="@firebase/installations",Fh="@firebase/installations-compat",Bh="@firebase/messaging",Vh="@firebase/messaging-compat",$h="@firebase/performance",qh="@firebase/performance-compat",Wh="@firebase/remote-config",Hh="@firebase/remote-config-compat",zh="@firebase/storage",Gh="@firebase/storage-compat",Kh="@firebase/firestore",Xh="@firebase/ai",Yh="@firebase/firestore-compat",Jh="firebase",Zh="12.12.0";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Mn="[DEFAULT]",Qh={[Ln]:"fire-core",[Eh]:"fire-core-compat",[xh]:"fire-analytics",[kh]:"fire-analytics-compat",[Dh]:"fire-app-check",[Rh]:"fire-app-check-compat",[Ph]:"fire-auth",[Ch]:"fire-auth-compat",[Nh]:"fire-rtdb",[Oh]:"fire-data-connect",[Uh]:"fire-rtdb-compat",[Lh]:"fire-fn",[Mh]:"fire-fn-compat",[jh]:"fire-iid",[Fh]:"fire-iid-compat",[Bh]:"fire-fcm",[Vh]:"fire-fcm-compat",[$h]:"fire-perf",[qh]:"fire-perf-compat",[Wh]:"fire-rc",[Hh]:"fire-rc-compat",[zh]:"fire-gcs",[Gh]:"fire-gcs-compat",[Kh]:"fire-fst",[Yh]:"fire-fst-compat",[Xh]:"fire-vertex","fire-js":"fire-js",[Jh]:"fire-js-all"};/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const er=new Map,ep=new Map,jn=new Map;function ri(t,e){try{t.container.addComponent(e)}catch(r){Fe.debug(`Component ${e.name} failed to register with FirebaseApp ${t.name}`,r)}}function Be(t){const e=t.name;if(jn.has(e))return Fe.debug(`There were multiple attempts to register component ${e}.`),!1;jn.set(e,t);for(const r of er.values())ri(r,t);for(const r of ep.values())ri(r,t);return!0}function lr(t,e){const r=t.container.getProvider("heartbeat").getImmediate({optional:!0});return r&&r.triggerHeartbeat(),t.container.getProvider(e)}function ie(t){return t==null?!1:t.settings!==void 0}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const tp={"no-app":"No Firebase App '{$appName}' has been created - call initializeApp() first","bad-app-name":"Illegal App name: '{$appName}'","duplicate-app":"Firebase App named '{$appName}' already exists with different options or config","app-deleted":"Firebase App named '{$appName}' already deleted","server-app-deleted":"Firebase Server App has been deleted","no-options":"Need to provide options, when not being deployed to hosting via source.","invalid-app-argument":"firebase.{$appName}() takes either no argument or a Firebase App instance.","invalid-log-argument":"First argument to `onLog` must be null or a function.","idb-open":"Error thrown when opening IndexedDB. Original error: {$originalErrorMessage}.","idb-get":"Error thrown when reading from IndexedDB. Original error: {$originalErrorMessage}.","idb-set":"Error thrown when writing to IndexedDB. Original error: {$originalErrorMessage}.","idb-delete":"Error thrown when deleting from IndexedDB. Original error: {$originalErrorMessage}.","finalization-registry-not-supported":"FirebaseServerApp deleteOnDeref field defined but the JS runtime does not support FinalizationRegistry.","invalid-server-app-environment":"FirebaseServerApp is not for use in browser environments."},rt=new bt("app","Firebase",tp);/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class rp{constructor(e,r,n){this._isDeleted=!1,this._options={...e},this._config={...r},this._name=r.name,this._automaticDataCollectionEnabled=r.automaticDataCollectionEnabled,this._container=n,this.container.addComponent(new Pe("app",()=>this,"PUBLIC"))}get automaticDataCollectionEnabled(){return this.checkDestroyed(),this._automaticDataCollectionEnabled}set automaticDataCollectionEnabled(e){this.checkDestroyed(),this._automaticDataCollectionEnabled=e}get name(){return this.checkDestroyed(),this._name}get options(){return this.checkDestroyed(),this._options}get config(){return this.checkDestroyed(),this._config}get container(){return this._container}get isDeleted(){return this._isDeleted}set isDeleted(e){this._isDeleted=e}checkDestroyed(){if(this.isDeleted)throw rt.create("app-deleted",{appName:this._name})}}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const dr=Zh;function Fa(t,e={}){let r=t;typeof e!="object"&&(e={name:e});const n={name:Mn,automaticDataCollectionEnabled:!0,...e},s=n.name;if(typeof s!="string"||!s)throw rt.create("bad-app-name",{appName:String(s)});if(r||(r=Ca()),!r)throw rt.create("no-options");const i=er.get(s);if(i){if(Pt(r,i.options)&&Pt(n,i.config))return i;throw rt.create("duplicate-app",{appName:s})}const a=new lh(s);for(const c of jn.values())a.addComponent(c);const o=new rp(r,n,a);return er.set(s,o),o}function Ba(t=Mn){const e=er.get(t);if(!e&&t===Mn&&Ca())return Fa();if(!e)throw rt.create("no-app",{appName:t});return e}function ni(){return Array.from(er.values())}function De(t,e,r){let n=Qh[t]??t;r&&(n+=`-${r}`);const s=n.match(/\s|\//),i=e.match(/\s|\//);if(s||i){const a=[`Unable to register library "${n}" with version "${e}":`];s&&a.push(`library name "${n}" contains illegal characters (whitespace or "/")`),s&&i&&a.push("and"),i&&a.push(`version name "${e}" contains illegal characters (whitespace or "/")`),Fe.warn(a.join(" "));return}Be(new Pe(`${n}-version`,()=>({library:n,version:e}),"VERSION"))}/**
 * @license
 * Copyright 2021 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const np="firebase-heartbeat-database",sp=1,tr="firebase-heartbeat-store";let yn=null;function Va(){return yn||(yn=Br(np,sp,{upgrade:(t,e)=>{switch(e){case 0:try{t.createObjectStore(tr)}catch(r){console.warn(r)}}}}).catch(t=>{throw rt.create("idb-open",{originalErrorMessage:t.message})})),yn}async function ip(t){try{const r=(await Va()).transaction(tr),n=await r.objectStore(tr).get($a(t));return await r.done,n}catch(e){if(e instanceof We)Fe.warn(e.message);else{const r=rt.create("idb-get",{originalErrorMessage:e==null?void 0:e.message});Fe.warn(r.message)}}}async function si(t,e){try{const n=(await Va()).transaction(tr,"readwrite");await n.objectStore(tr).put(e,$a(t)),await n.done}catch(r){if(r instanceof We)Fe.warn(r.message);else{const n=rt.create("idb-set",{originalErrorMessage:r==null?void 0:r.message});Fe.warn(n.message)}}}function $a(t){return`${t.name}!${t.options.appId}`}/**
 * @license
 * Copyright 2021 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const ap=1024,op=30;class cp{constructor(e){this.container=e,this._heartbeatsCache=null;const r=this.container.getProvider("app").getImmediate();this._storage=new dp(r),this._heartbeatsCachePromise=this._storage.read().then(n=>(this._heartbeatsCache=n,n))}async triggerHeartbeat(){var e,r;try{const s=this.container.getProvider("platform-logger").getImmediate().getPlatformInfoString(),i=ii();if(((e=this._heartbeatsCache)==null?void 0:e.heartbeats)==null&&(this._heartbeatsCache=await this._heartbeatsCachePromise,((r=this._heartbeatsCache)==null?void 0:r.heartbeats)==null)||this._heartbeatsCache.lastSentHeartbeatDate===i||this._heartbeatsCache.heartbeats.some(a=>a.date===i))return;if(this._heartbeatsCache.heartbeats.push({date:i,agent:s}),this._heartbeatsCache.heartbeats.length>op){const a=up(this._heartbeatsCache.heartbeats);this._heartbeatsCache.heartbeats.splice(a,1)}return this._storage.overwrite(this._heartbeatsCache)}catch(n){Fe.warn(n)}}async getHeartbeatsHeader(){var e;try{if(this._heartbeatsCache===null&&await this._heartbeatsCachePromise,((e=this._heartbeatsCache)==null?void 0:e.heartbeats)==null||this._heartbeatsCache.heartbeats.length===0)return"";const r=ii(),{heartbeatsToSend:n,unsentEntries:s}=lp(this._heartbeatsCache.heartbeats),i=Da(JSON.stringify({version:2,heartbeats:n}));return this._heartbeatsCache.lastSentHeartbeatDate=r,s.length>0?(this._heartbeatsCache.heartbeats=s,await this._storage.overwrite(this._heartbeatsCache)):(this._heartbeatsCache.heartbeats=[],this._storage.overwrite(this._heartbeatsCache)),i}catch(r){return Fe.warn(r),""}}}function ii(){return new Date().toISOString().substring(0,10)}function lp(t,e=ap){const r=[];let n=t.slice();for(const s of t){const i=r.find(a=>a.agent===s.agent);if(i){if(i.dates.push(s.date),ai(r)>e){i.dates.pop();break}}else if(r.push({agent:s.agent,dates:[s.date]}),ai(r)>e){r.pop();break}n=n.slice(1)}return{heartbeatsToSend:r,unsentEntries:n}}class dp{constructor(e){this.app=e,this._canUseIndexedDBPromise=this.runIndexedDBEnvironmentCheck()}async runIndexedDBEnvironmentCheck(){return Oa()?Ua().then(()=>!0).catch(()=>!1):!1}async read(){if(await this._canUseIndexedDBPromise){const r=await ip(this.app);return r!=null&&r.heartbeats?r:{heartbeats:[]}}else return{heartbeats:[]}}async overwrite(e){if(await this._canUseIndexedDBPromise){const n=await this.read();return si(this.app,{lastSentHeartbeatDate:e.lastSentHeartbeatDate??n.lastSentHeartbeatDate,heartbeats:e.heartbeats})}else return}async add(e){if(await this._canUseIndexedDBPromise){const n=await this.read();return si(this.app,{lastSentHeartbeatDate:e.lastSentHeartbeatDate??n.lastSentHeartbeatDate,heartbeats:[...n.heartbeats,...e.heartbeats]})}else return}}function ai(t){return Da(JSON.stringify({version:2,heartbeats:t})).length}function up(t){if(t.length===0)return-1;let e=0,r=t[0].date;for(let n=1;n<t.length;n++)t[n].date<r&&(r=t[n].date,e=n);return e}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function hp(t){Be(new Pe("platform-logger",e=>new Ih(e),"PRIVATE")),Be(new Pe("heartbeat",e=>new cp(e),"PRIVATE")),De(Ln,ti,t),De(Ln,ti,"esm2020"),De("fire-js","")}hp("");var pp="firebase",fp="12.12.1";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */De(pp,fp,"app");function qa(){return{"dependent-sdk-initialized-before-auth":"Another Firebase SDK was initialized and is trying to use Auth before Auth is initialized. Please be sure to call `initializeAuth` or `getAuth` before starting any other Firebase SDK."}}const mp=qa,Wa=new bt("auth","Firebase",qa());/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Nr=new La("@firebase/auth");function gp(t,...e){Nr.logLevel<=z.WARN&&Nr.warn(`Auth (${dr}): ${t}`,...e)}function kr(t,...e){Nr.logLevel<=z.ERROR&&Nr.error(`Auth (${dr}): ${t}`,...e)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ve(t,...e){throw ts(t,...e)}function be(t,...e){return ts(t,...e)}function es(t,e,r){const n={...mp(),[e]:r};return new bt("auth","Firebase",n).create(e,{appName:t.name})}function me(t){return es(t,"operation-not-supported-in-this-environment","Operations that alter the current user are not supported in conjunction with FirebaseServerApp")}function Vr(t,e,r){const n=r;if(!(e instanceof n))throw n.name!==e.constructor.name&&ve(t,"argument-error"),es(t,"argument-error",`Type of ${e.constructor.name} does not match expected instance.Did you pass a reference from a different Auth SDK?`)}function ts(t,...e){if(typeof t!="string"){const r=e[0],n=[...e.slice(1)];return n[0]&&(n[0].appName=t.name),t._errorFactory.create(r,...n)}return Wa.create(t,...e)}function _(t,e,...r){if(!t)throw ts(e,...r)}function Le(t){const e="INTERNAL ASSERTION FAILED: "+t;throw kr(e),new Error(e)}function Ve(t,e){t||Le(e)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function rr(){var t;return typeof self<"u"&&((t=self.location)==null?void 0:t.href)||""}function rs(){return oi()==="http:"||oi()==="https:"}function oi(){var t;return typeof self<"u"&&((t=self.location)==null?void 0:t.protocol)||null}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function yp(){return typeof navigator<"u"&&navigator&&"onLine"in navigator&&typeof navigator.onLine=="boolean"&&(rs()||Wu()||"connection"in navigator)?navigator.onLine:!0}function bp(){if(typeof navigator>"u")return null;const t=navigator;return t.languages&&t.languages[0]||t.language||null}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class ur{constructor(e,r){this.shortDelay=e,this.longDelay=r,Ve(r>e,"Short delay should be less than long delay!"),this.isMobile=$u()||Hu()}get(){return yp()?this.isMobile?this.longDelay:this.shortDelay:Math.min(5e3,this.shortDelay)}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ns(t,e){Ve(t.emulator,"Emulator should always be set here");const{url:r}=t.emulator;return e?`${r}${e.startsWith("/")?e.slice(1):e}`:r}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ha{static initialize(e,r,n){this.fetchImpl=e,r&&(this.headersImpl=r),n&&(this.responseImpl=n)}static fetch(){if(this.fetchImpl)return this.fetchImpl;if(typeof self<"u"&&"fetch"in self)return self.fetch;if(typeof globalThis<"u"&&globalThis.fetch)return globalThis.fetch;if(typeof fetch<"u")return fetch;Le("Could not find fetch implementation, make sure you call FetchProvider.initialize() with an appropriate polyfill")}static headers(){if(this.headersImpl)return this.headersImpl;if(typeof self<"u"&&"Headers"in self)return self.Headers;if(typeof globalThis<"u"&&globalThis.Headers)return globalThis.Headers;if(typeof Headers<"u")return Headers;Le("Could not find Headers implementation, make sure you call FetchProvider.initialize() with an appropriate polyfill")}static response(){if(this.responseImpl)return this.responseImpl;if(typeof self<"u"&&"Response"in self)return self.Response;if(typeof globalThis<"u"&&globalThis.Response)return globalThis.Response;if(typeof Response<"u")return Response;Le("Could not find Response implementation, make sure you call FetchProvider.initialize() with an appropriate polyfill")}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const wp={CREDENTIAL_MISMATCH:"custom-token-mismatch",MISSING_CUSTOM_TOKEN:"internal-error",INVALID_IDENTIFIER:"invalid-email",MISSING_CONTINUE_URI:"internal-error",INVALID_PASSWORD:"wrong-password",MISSING_PASSWORD:"missing-password",INVALID_LOGIN_CREDENTIALS:"invalid-credential",EMAIL_EXISTS:"email-already-in-use",PASSWORD_LOGIN_DISABLED:"operation-not-allowed",INVALID_IDP_RESPONSE:"invalid-credential",INVALID_PENDING_TOKEN:"invalid-credential",FEDERATED_USER_ID_ALREADY_LINKED:"credential-already-in-use",MISSING_REQ_TYPE:"internal-error",EMAIL_NOT_FOUND:"user-not-found",RESET_PASSWORD_EXCEED_LIMIT:"too-many-requests",EXPIRED_OOB_CODE:"expired-action-code",INVALID_OOB_CODE:"invalid-action-code",MISSING_OOB_CODE:"internal-error",CREDENTIAL_TOO_OLD_LOGIN_AGAIN:"requires-recent-login",INVALID_ID_TOKEN:"invalid-user-token",TOKEN_EXPIRED:"user-token-expired",USER_NOT_FOUND:"user-token-expired",TOO_MANY_ATTEMPTS_TRY_LATER:"too-many-requests",PASSWORD_DOES_NOT_MEET_REQUIREMENTS:"password-does-not-meet-requirements",INVALID_CODE:"invalid-verification-code",INVALID_SESSION_INFO:"invalid-verification-id",INVALID_TEMPORARY_PROOF:"invalid-credential",MISSING_SESSION_INFO:"missing-verification-id",SESSION_EXPIRED:"code-expired",MISSING_ANDROID_PACKAGE_NAME:"missing-android-pkg-name",UNAUTHORIZED_DOMAIN:"unauthorized-continue-uri",INVALID_OAUTH_CLIENT_ID:"invalid-oauth-client-id",ADMIN_ONLY_OPERATION:"admin-restricted-operation",INVALID_MFA_PENDING_CREDENTIAL:"invalid-multi-factor-session",MFA_ENROLLMENT_NOT_FOUND:"multi-factor-info-not-found",MISSING_MFA_ENROLLMENT_ID:"missing-multi-factor-info",MISSING_MFA_PENDING_CREDENTIAL:"missing-multi-factor-session",SECOND_FACTOR_EXISTS:"second-factor-already-in-use",SECOND_FACTOR_LIMIT_EXCEEDED:"maximum-second-factor-count-exceeded",BLOCKING_FUNCTION_ERROR_RESPONSE:"internal-error",RECAPTCHA_NOT_ENABLED:"recaptcha-not-enabled",MISSING_RECAPTCHA_TOKEN:"missing-recaptcha-token",INVALID_RECAPTCHA_TOKEN:"invalid-recaptcha-token",INVALID_RECAPTCHA_ACTION:"invalid-recaptcha-action",MISSING_CLIENT_TYPE:"missing-client-type",MISSING_RECAPTCHA_VERSION:"missing-recaptcha-version",INVALID_RECAPTCHA_VERSION:"invalid-recaptcha-version",INVALID_REQ_TYPE:"invalid-req-type"};/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const vp=["/v1/accounts:signInWithCustomToken","/v1/accounts:signInWithEmailLink","/v1/accounts:signInWithIdp","/v1/accounts:signInWithPassword","/v1/accounts:signInWithPhoneNumber","/v1/token"],_p=new ur(3e4,6e4);function re(t,e){return t.tenantId&&!e.tenantId?{...e,tenantId:t.tenantId}:e}async function ne(t,e,r,n,s={}){return za(t,s,async()=>{let i={},a={};n&&(e==="GET"?a=n:i={body:JSON.stringify(n)});const o=Ot({key:t.config.apiKey,...a}).slice(1),c=await t._getAdditionalHeaders();c["Content-Type"]="application/json",t.languageCode&&(c["X-Firebase-Locale"]=t.languageCode);const l={method:e,headers:c,...i};return qu()||(l.referrerPolicy="no-referrer"),t.emulatorConfig&&Zn(t.emulatorConfig.host)&&(l.credentials="include"),Ha.fetch()(await Ga(t,t.config.apiHost,r,o),l)})}async function za(t,e,r){t._canInitEmulator=!1;const n={...wp,...e};try{const s=new Sp(t),i=await Promise.race([r(),s.promise]);s.clearNetworkTimeout();const a=await i.json();if("needConfirmation"in a)throw Gt(t,"account-exists-with-different-credential",a);if(i.ok&&!("errorMessage"in a))return a;{const o=i.ok?a.errorMessage:a.error.message,[c,l]=o.split(" : ");if(c==="FEDERATED_USER_ID_ALREADY_LINKED")throw Gt(t,"credential-already-in-use",a);if(c==="EMAIL_EXISTS")throw Gt(t,"email-already-in-use",a);if(c==="USER_DISABLED")throw Gt(t,"user-disabled",a);const u=n[c]||c.toLowerCase().replace(/[_\s]+/g,"-");if(l)throw es(t,u,l);ve(t,u)}}catch(s){if(s instanceof We)throw s;ve(t,"network-request-failed",{message:String(s)})}}async function He(t,e,r,n,s={}){const i=await ne(t,e,r,n,s);return"mfaPendingCredential"in i&&ve(t,"multi-factor-auth-required",{_serverResponse:i}),i}async function Ga(t,e,r,n){const s=`${e}${r}?${n}`,i=t,a=i.config.emulator?ns(t.config,s):`${t.config.apiScheme}://${s}`;return vp.includes(r)&&(await i._persistenceManagerAvailable,i._getPersistenceType()==="COOKIE")?i._getPersistence()._getFinalTarget(a).toString():a}function Tp(t){switch(t){case"ENFORCE":return"ENFORCE";case"AUDIT":return"AUDIT";case"OFF":return"OFF";default:return"ENFORCEMENT_STATE_UNSPECIFIED"}}class Sp{clearNetworkTimeout(){clearTimeout(this.timer)}constructor(e){this.auth=e,this.timer=null,this.promise=new Promise((r,n)=>{this.timer=setTimeout(()=>n(be(this.auth,"network-request-failed")),_p.get())})}}function Gt(t,e,r){const n={appName:t.name};r.email&&(n.email=r.email),r.phoneNumber&&(n.phoneNumber=r.phoneNumber);const s=be(t,e,n);return s.customData._tokenResponse=r,s}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ci(t){return t!==void 0&&t.getResponse!==void 0}function li(t){return t!==void 0&&t.enterprise!==void 0}class Ka{constructor(e){if(this.siteKey="",this.recaptchaEnforcementState=[],e.recaptchaKey===void 0)throw new Error("recaptchaKey undefined");this.siteKey=e.recaptchaKey.split("/")[3],this.recaptchaEnforcementState=e.recaptchaEnforcementState}getProviderEnforcementState(e){if(!this.recaptchaEnforcementState||this.recaptchaEnforcementState.length===0)return null;for(const r of this.recaptchaEnforcementState)if(r.provider&&r.provider===e)return Tp(r.enforcementState);return null}isProviderEnabled(e){return this.getProviderEnforcementState(e)==="ENFORCE"||this.getProviderEnforcementState(e)==="AUDIT"}isAnyProviderEnabled(){return this.isProviderEnabled("EMAIL_PASSWORD_PROVIDER")||this.isProviderEnabled("PHONE_PROVIDER")}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Ip(t){return(await ne(t,"GET","/v1/recaptchaParams")).recaptchaSiteKey||""}async function Xa(t,e){return ne(t,"GET","/v2/recaptchaConfig",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Ap(t,e){return ne(t,"POST","/v1/accounts:delete",e)}async function Ep(t,e){return ne(t,"POST","/v1/accounts:update",e)}async function Or(t,e){return ne(t,"POST","/v1/accounts:lookup",e)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Yt(t){if(t)try{const e=new Date(Number(t));if(!isNaN(e.getTime()))return e.toUTCString()}catch{}}async function kp(t,e=!1){const r=W(t),n=await r.getIdToken(e),s=$r(n);_(s&&s.exp&&s.auth_time&&s.iat,r.auth,"internal-error");const i=typeof s.firebase=="object"?s.firebase:void 0,a=i==null?void 0:i.sign_in_provider;return{claims:s,token:n,authTime:Yt(bn(s.auth_time)),issuedAtTime:Yt(bn(s.iat)),expirationTime:Yt(bn(s.exp)),signInProvider:a||null,signInSecondFactor:(i==null?void 0:i.sign_in_second_factor)||null}}function bn(t){return Number(t)*1e3}function $r(t){const[e,r,n]=t.split(".");if(e===void 0||r===void 0||n===void 0)return kr("JWT malformed, contained fewer than 3 sections"),null;try{const s=Pa(r);return s?JSON.parse(s):(kr("Failed to decode base64 JWT payload"),null)}catch(s){return kr("Caught error parsing JWT payload as JSON",s==null?void 0:s.toString()),null}}function di(t){const e=$r(t);return _(e,"internal-error"),_(typeof e.exp<"u","internal-error"),_(typeof e.iat<"u","internal-error"),Number(e.exp)-Number(e.iat)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function pt(t,e,r=!1){if(r)return e;try{return await e}catch(n){throw n instanceof We&&xp(n)&&t.auth.currentUser===t&&await t.auth.signOut(),n}}function xp({code:t}){return t==="auth/user-disabled"||t==="auth/user-token-expired"}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Rp{constructor(e){this.user=e,this.isRunning=!1,this.timerId=null,this.errorBackoff=3e4}_start(){this.isRunning||(this.isRunning=!0,this.schedule())}_stop(){this.isRunning&&(this.isRunning=!1,this.timerId!==null&&clearTimeout(this.timerId))}getInterval(e){if(e){const r=this.errorBackoff;return this.errorBackoff=Math.min(this.errorBackoff*2,96e4),r}else{this.errorBackoff=3e4;const n=(this.user.stsTokenManager.expirationTime??0)-Date.now()-3e5;return Math.max(0,n)}}schedule(e=!1){if(!this.isRunning)return;const r=this.getInterval(e);this.timerId=setTimeout(async()=>{await this.iteration()},r)}async iteration(){try{await this.user.getIdToken(!0)}catch(e){(e==null?void 0:e.code)==="auth/network-request-failed"&&this.schedule(!0);return}this.schedule()}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Fn{constructor(e,r){this.createdAt=e,this.lastLoginAt=r,this._initializeTime()}_initializeTime(){this.lastSignInTime=Yt(this.lastLoginAt),this.creationTime=Yt(this.createdAt)}_copy(e){this.createdAt=e.createdAt,this.lastLoginAt=e.lastLoginAt,this._initializeTime()}toJSON(){return{createdAt:this.createdAt,lastLoginAt:this.lastLoginAt}}}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function nr(t){var p;const e=t.auth,r=await t.getIdToken(),n=await pt(t,Or(e,{idToken:r}));_(n==null?void 0:n.users.length,e,"internal-error");const s=n.users[0];t._notifyReloadListener(s);const i=(p=s.providerUserInfo)!=null&&p.length?Ya(s.providerUserInfo):[],a=Pp(t.providerData,i),o=t.isAnonymous,c=!(t.email&&s.passwordHash)&&!(a!=null&&a.length),l=o?c:!1,u={uid:s.localId,displayName:s.displayName||null,photoURL:s.photoUrl||null,email:s.email||null,emailVerified:s.emailVerified||!1,phoneNumber:s.phoneNumber||null,tenantId:s.tenantId||null,providerData:a,metadata:new Fn(s.createdAt,s.lastLoginAt),isAnonymous:l};Object.assign(t,u)}async function Dp(t){const e=W(t);await nr(e),await e.auth._persistUserIfCurrent(e),e.auth._notifyListenersIfCurrent(e)}function Pp(t,e){return[...t.filter(n=>!e.some(s=>s.providerId===n.providerId)),...e]}function Ya(t){return t.map(({providerId:e,...r})=>({providerId:e,uid:r.rawId||"",displayName:r.displayName||null,email:r.email||null,phoneNumber:r.phoneNumber||null,photoURL:r.photoUrl||null}))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Cp(t,e){const r=await za(t,{},async()=>{const n=Ot({grant_type:"refresh_token",refresh_token:e}).slice(1),{tokenApiHost:s,apiKey:i}=t.config,a=await Ga(t,s,"/v1/token",`key=${i}`),o=await t._getAdditionalHeaders();o["Content-Type"]="application/x-www-form-urlencoded";const c={method:"POST",headers:o,body:n};return t.emulatorConfig&&Zn(t.emulatorConfig.host)&&(c.credentials="include"),Ha.fetch()(a,c)});return{accessToken:r.access_token,expiresIn:r.expires_in,refreshToken:r.refresh_token}}async function Np(t,e){return ne(t,"POST","/v2/accounts:revokeToken",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Et{constructor(){this.refreshToken=null,this.accessToken=null,this.expirationTime=null}get isExpired(){return!this.expirationTime||Date.now()>this.expirationTime-3e4}updateFromServerResponse(e){_(e.idToken,"internal-error"),_(typeof e.idToken<"u","internal-error"),_(typeof e.refreshToken<"u","internal-error");const r="expiresIn"in e&&typeof e.expiresIn<"u"?Number(e.expiresIn):di(e.idToken);this.updateTokensAndExpiration(e.idToken,e.refreshToken,r)}updateFromIdToken(e){_(e.length!==0,"internal-error");const r=di(e);this.updateTokensAndExpiration(e,null,r)}async getToken(e,r=!1){return!r&&this.accessToken&&!this.isExpired?this.accessToken:(_(this.refreshToken,e,"user-token-expired"),this.refreshToken?(await this.refresh(e,this.refreshToken),this.accessToken):null)}clearRefreshToken(){this.refreshToken=null}async refresh(e,r){const{accessToken:n,refreshToken:s,expiresIn:i}=await Cp(e,r);this.updateTokensAndExpiration(n,s,Number(i))}updateTokensAndExpiration(e,r,n){this.refreshToken=r||null,this.accessToken=e||null,this.expirationTime=Date.now()+n*1e3}static fromJSON(e,r){const{refreshToken:n,accessToken:s,expirationTime:i}=r,a=new Et;return n&&(_(typeof n=="string","internal-error",{appName:e}),a.refreshToken=n),s&&(_(typeof s=="string","internal-error",{appName:e}),a.accessToken=s),i&&(_(typeof i=="number","internal-error",{appName:e}),a.expirationTime=i),a}toJSON(){return{refreshToken:this.refreshToken,accessToken:this.accessToken,expirationTime:this.expirationTime}}_assign(e){this.accessToken=e.accessToken,this.refreshToken=e.refreshToken,this.expirationTime=e.expirationTime}_clone(){return Object.assign(new Et,this.toJSON())}_performRefresh(){return Le("not implemented")}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Je(t,e){_(typeof t=="string"||typeof t>"u","internal-error",{appName:e})}class ke{constructor({uid:e,auth:r,stsTokenManager:n,...s}){this.providerId="firebase",this.proactiveRefresh=new Rp(this),this.reloadUserInfo=null,this.reloadListener=null,this.uid=e,this.auth=r,this.stsTokenManager=n,this.accessToken=n.accessToken,this.displayName=s.displayName||null,this.email=s.email||null,this.emailVerified=s.emailVerified||!1,this.phoneNumber=s.phoneNumber||null,this.photoURL=s.photoURL||null,this.isAnonymous=s.isAnonymous||!1,this.tenantId=s.tenantId||null,this.providerData=s.providerData?[...s.providerData]:[],this.metadata=new Fn(s.createdAt||void 0,s.lastLoginAt||void 0)}async getIdToken(e){const r=await pt(this,this.stsTokenManager.getToken(this.auth,e));return _(r,this.auth,"internal-error"),this.accessToken!==r&&(this.accessToken=r,await this.auth._persistUserIfCurrent(this),this.auth._notifyListenersIfCurrent(this)),r}getIdTokenResult(e){return kp(this,e)}reload(){return Dp(this)}_assign(e){this!==e&&(_(this.uid===e.uid,this.auth,"internal-error"),this.displayName=e.displayName,this.photoURL=e.photoURL,this.email=e.email,this.emailVerified=e.emailVerified,this.phoneNumber=e.phoneNumber,this.isAnonymous=e.isAnonymous,this.tenantId=e.tenantId,this.providerData=e.providerData.map(r=>({...r})),this.metadata._copy(e.metadata),this.stsTokenManager._assign(e.stsTokenManager))}_clone(e){const r=new ke({...this,auth:e,stsTokenManager:this.stsTokenManager._clone()});return r.metadata._copy(this.metadata),r}_onReload(e){_(!this.reloadListener,this.auth,"internal-error"),this.reloadListener=e,this.reloadUserInfo&&(this._notifyReloadListener(this.reloadUserInfo),this.reloadUserInfo=null)}_notifyReloadListener(e){this.reloadListener?this.reloadListener(e):this.reloadUserInfo=e}_startProactiveRefresh(){this.proactiveRefresh._start()}_stopProactiveRefresh(){this.proactiveRefresh._stop()}async _updateTokensIfNecessary(e,r=!1){let n=!1;e.idToken&&e.idToken!==this.stsTokenManager.accessToken&&(this.stsTokenManager.updateFromServerResponse(e),n=!0),r&&await nr(this),await this.auth._persistUserIfCurrent(this),n&&this.auth._notifyListenersIfCurrent(this)}async delete(){if(ie(this.auth.app))return Promise.reject(me(this.auth));const e=await this.getIdToken();return await pt(this,Ap(this.auth,{idToken:e})),this.stsTokenManager.clearRefreshToken(),this.auth.signOut()}toJSON(){return{uid:this.uid,email:this.email||void 0,emailVerified:this.emailVerified,displayName:this.displayName||void 0,isAnonymous:this.isAnonymous,photoURL:this.photoURL||void 0,phoneNumber:this.phoneNumber||void 0,tenantId:this.tenantId||void 0,providerData:this.providerData.map(e=>({...e})),stsTokenManager:this.stsTokenManager.toJSON(),_redirectEventId:this._redirectEventId,...this.metadata.toJSON(),apiKey:this.auth.config.apiKey,appName:this.auth.name}}get refreshToken(){return this.stsTokenManager.refreshToken||""}static _fromJSON(e,r){const n=r.displayName??void 0,s=r.email??void 0,i=r.phoneNumber??void 0,a=r.photoURL??void 0,o=r.tenantId??void 0,c=r._redirectEventId??void 0,l=r.createdAt??void 0,u=r.lastLoginAt??void 0,{uid:p,emailVerified:f,isAnonymous:h,providerData:w,stsTokenManager:y}=r;_(p&&y,e,"internal-error");const m=Et.fromJSON(this.name,y);_(typeof p=="string",e,"internal-error"),Je(n,e.name),Je(s,e.name),_(typeof f=="boolean",e,"internal-error"),_(typeof h=="boolean",e,"internal-error"),Je(i,e.name),Je(a,e.name),Je(o,e.name),Je(c,e.name),Je(l,e.name),Je(u,e.name);const g=new ke({uid:p,auth:e,email:s,emailVerified:f,displayName:n,isAnonymous:h,photoURL:a,phoneNumber:i,tenantId:o,stsTokenManager:m,createdAt:l,lastLoginAt:u});return w&&Array.isArray(w)&&(g.providerData=w.map(T=>({...T}))),c&&(g._redirectEventId=c),g}static async _fromIdTokenResponse(e,r,n=!1){const s=new Et;s.updateFromServerResponse(r);const i=new ke({uid:r.localId,auth:e,stsTokenManager:s,isAnonymous:n});return await nr(i),i}static async _fromGetAccountInfoResponse(e,r,n){const s=r.users[0];_(s.localId!==void 0,"internal-error");const i=s.providerUserInfo!==void 0?Ya(s.providerUserInfo):[],a=!(s.email&&s.passwordHash)&&!(i!=null&&i.length),o=new Et;o.updateFromIdToken(n);const c=new ke({uid:s.localId,auth:e,stsTokenManager:o,isAnonymous:a}),l={uid:s.localId,displayName:s.displayName||null,photoURL:s.photoUrl||null,email:s.email||null,emailVerified:s.emailVerified||!1,phoneNumber:s.phoneNumber||null,tenantId:s.tenantId||null,providerData:i,metadata:new Fn(s.createdAt,s.lastLoginAt),isAnonymous:!(s.email&&s.passwordHash)&&!(i!=null&&i.length)};return Object.assign(c,l),c}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const ui=new Map;function Me(t){Ve(t instanceof Function,"Expected a class definition");let e=ui.get(t);return e?(Ve(e instanceof t,"Instance stored in cache mismatched with class"),e):(e=new t,ui.set(t,e),e)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ja{constructor(){this.type="NONE",this.storage={}}async _isAvailable(){return!0}async _set(e,r){this.storage[e]=r}async _get(e){const r=this.storage[e];return r===void 0?null:r}async _remove(e){delete this.storage[e]}_addListener(e,r){}_removeListener(e,r){}}Ja.type="NONE";const hi=Ja;/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function xr(t,e,r){return`firebase:${t}:${e}:${r}`}class kt{constructor(e,r,n){this.persistence=e,this.auth=r,this.userKey=n;const{config:s,name:i}=this.auth;this.fullUserKey=xr(this.userKey,s.apiKey,i),this.fullPersistenceKey=xr("persistence",s.apiKey,i),this.boundEventHandler=r._onStorageEvent.bind(r),this.persistence._addListener(this.fullUserKey,this.boundEventHandler)}setCurrentUser(e){return this.persistence._set(this.fullUserKey,e.toJSON())}async getCurrentUser(){const e=await this.persistence._get(this.fullUserKey);if(!e)return null;if(typeof e=="string"){const r=await Or(this.auth,{idToken:e}).catch(()=>{});return r?ke._fromGetAccountInfoResponse(this.auth,r,e):null}return ke._fromJSON(this.auth,e)}removeCurrentUser(){return this.persistence._remove(this.fullUserKey)}savePersistenceForRedirect(){return this.persistence._set(this.fullPersistenceKey,this.persistence.type)}async setPersistence(e){if(this.persistence===e)return;const r=await this.getCurrentUser();if(await this.removeCurrentUser(),this.persistence=e,r)return this.setCurrentUser(r)}delete(){this.persistence._removeListener(this.fullUserKey,this.boundEventHandler)}static async create(e,r,n="authUser"){if(!r.length)return new kt(Me(hi),e,n);const s=(await Promise.all(r.map(async l=>{if(await l._isAvailable())return l}))).filter(l=>l);let i=s[0]||Me(hi);const a=xr(n,e.config.apiKey,e.name);let o=null;for(const l of r)try{const u=await l._get(a);if(u){let p;if(typeof u=="string"){const f=await Or(e,{idToken:u}).catch(()=>{});if(!f)break;p=await ke._fromGetAccountInfoResponse(e,f,u)}else p=ke._fromJSON(e,u);l!==i&&(o=p),i=l;break}}catch{}const c=s.filter(l=>l._shouldAllowMigration);return!i._shouldAllowMigration||!c.length?new kt(i,e,n):(i=c[0],o&&await i._set(a,o.toJSON()),await Promise.all(r.map(async l=>{if(l!==i)try{await l._remove(a)}catch{}})),new kt(i,e,n))}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function pi(t){const e=t.toLowerCase();if(e.includes("opera/")||e.includes("opr/")||e.includes("opios/"))return"Opera";if(to(e))return"IEMobile";if(e.includes("msie")||e.includes("trident/"))return"IE";if(e.includes("edge/"))return"Edge";if(Za(e))return"Firefox";if(e.includes("silk/"))return"Silk";if(no(e))return"Blackberry";if(so(e))return"Webos";if(Qa(e))return"Safari";if((e.includes("chrome/")||eo(e))&&!e.includes("edge/"))return"Chrome";if(ro(e))return"Android";{const r=/([a-zA-Z\d\.]+)\/[a-zA-Z\d\.]*$/,n=t.match(r);if((n==null?void 0:n.length)===2)return n[1]}return"Other"}function Za(t=ge()){return/firefox\//i.test(t)}function Qa(t=ge()){const e=t.toLowerCase();return e.includes("safari/")&&!e.includes("chrome/")&&!e.includes("crios/")&&!e.includes("android")}function eo(t=ge()){return/crios\//i.test(t)}function to(t=ge()){return/iemobile/i.test(t)}function ro(t=ge()){return/android/i.test(t)}function no(t=ge()){return/blackberry/i.test(t)}function so(t=ge()){return/webos/i.test(t)}function ss(t=ge()){return/iphone|ipad|ipod/i.test(t)||/macintosh/i.test(t)&&/mobile/i.test(t)}function Op(t=ge()){var e;return ss(t)&&!!((e=window.navigator)!=null&&e.standalone)}function Up(){return zu()&&document.documentMode===10}function io(t=ge()){return ss(t)||ro(t)||so(t)||no(t)||/windows phone/i.test(t)||to(t)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ao(t,e=[]){let r;switch(t){case"Browser":r=pi(ge());break;case"Worker":r=`${pi(ge())}-${t}`;break;default:r=t}const n=e.length?e.join(","):"FirebaseCore-web";return`${r}/JsCore/${dr}/${n}`}/**
 * @license
 * Copyright 2022 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Lp{constructor(e){this.auth=e,this.queue=[]}pushCallback(e,r){const n=i=>new Promise((a,o)=>{try{const c=e(i);a(c)}catch(c){o(c)}});n.onAbort=r,this.queue.push(n);const s=this.queue.length-1;return()=>{this.queue[s]=()=>Promise.resolve()}}async runMiddleware(e){if(this.auth.currentUser===e)return;const r=[];try{for(const n of this.queue)await n(e),n.onAbort&&r.push(n.onAbort)}catch(n){r.reverse();for(const s of r)try{s()}catch{}throw this.auth._errorFactory.create("login-blocked",{originalMessage:n==null?void 0:n.message})}}}/**
 * @license
 * Copyright 2023 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Mp(t,e={}){return ne(t,"GET","/v2/passwordPolicy",re(t,e))}/**
 * @license
 * Copyright 2023 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const jp=6;class Fp{constructor(e){var n;const r=e.customStrengthOptions;this.customStrengthOptions={},this.customStrengthOptions.minPasswordLength=r.minPasswordLength??jp,r.maxPasswordLength&&(this.customStrengthOptions.maxPasswordLength=r.maxPasswordLength),r.containsLowercaseCharacter!==void 0&&(this.customStrengthOptions.containsLowercaseLetter=r.containsLowercaseCharacter),r.containsUppercaseCharacter!==void 0&&(this.customStrengthOptions.containsUppercaseLetter=r.containsUppercaseCharacter),r.containsNumericCharacter!==void 0&&(this.customStrengthOptions.containsNumericCharacter=r.containsNumericCharacter),r.containsNonAlphanumericCharacter!==void 0&&(this.customStrengthOptions.containsNonAlphanumericCharacter=r.containsNonAlphanumericCharacter),this.enforcementState=e.enforcementState,this.enforcementState==="ENFORCEMENT_STATE_UNSPECIFIED"&&(this.enforcementState="OFF"),this.allowedNonAlphanumericCharacters=((n=e.allowedNonAlphanumericCharacters)==null?void 0:n.join(""))??"",this.forceUpgradeOnSignin=e.forceUpgradeOnSignin??!1,this.schemaVersion=e.schemaVersion}validatePassword(e){const r={isValid:!0,passwordPolicy:this};return this.validatePasswordLengthOptions(e,r),this.validatePasswordCharacterOptions(e,r),r.isValid&&(r.isValid=r.meetsMinPasswordLength??!0),r.isValid&&(r.isValid=r.meetsMaxPasswordLength??!0),r.isValid&&(r.isValid=r.containsLowercaseLetter??!0),r.isValid&&(r.isValid=r.containsUppercaseLetter??!0),r.isValid&&(r.isValid=r.containsNumericCharacter??!0),r.isValid&&(r.isValid=r.containsNonAlphanumericCharacter??!0),r}validatePasswordLengthOptions(e,r){const n=this.customStrengthOptions.minPasswordLength,s=this.customStrengthOptions.maxPasswordLength;n&&(r.meetsMinPasswordLength=e.length>=n),s&&(r.meetsMaxPasswordLength=e.length<=s)}validatePasswordCharacterOptions(e,r){this.updatePasswordCharacterOptionsStatuses(r,!1,!1,!1,!1);let n;for(let s=0;s<e.length;s++)n=e.charAt(s),this.updatePasswordCharacterOptionsStatuses(r,n>="a"&&n<="z",n>="A"&&n<="Z",n>="0"&&n<="9",this.allowedNonAlphanumericCharacters.includes(n))}updatePasswordCharacterOptionsStatuses(e,r,n,s,i){this.customStrengthOptions.containsLowercaseLetter&&(e.containsLowercaseLetter||(e.containsLowercaseLetter=r)),this.customStrengthOptions.containsUppercaseLetter&&(e.containsUppercaseLetter||(e.containsUppercaseLetter=n)),this.customStrengthOptions.containsNumericCharacter&&(e.containsNumericCharacter||(e.containsNumericCharacter=s)),this.customStrengthOptions.containsNonAlphanumericCharacter&&(e.containsNonAlphanumericCharacter||(e.containsNonAlphanumericCharacter=i))}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Bp{constructor(e,r,n,s){this.app=e,this.heartbeatServiceProvider=r,this.appCheckServiceProvider=n,this.config=s,this.currentUser=null,this.emulatorConfig=null,this.operations=Promise.resolve(),this.authStateSubscription=new fi(this),this.idTokenSubscription=new fi(this),this.beforeStateQueue=new Lp(this),this.redirectUser=null,this.isProactiveRefreshEnabled=!1,this.EXPECTED_PASSWORD_POLICY_SCHEMA_VERSION=1,this._canInitEmulator=!0,this._isInitialized=!1,this._deleted=!1,this._initializationPromise=null,this._popupRedirectResolver=null,this._errorFactory=Wa,this._agentRecaptchaConfig=null,this._tenantRecaptchaConfigs={},this._projectPasswordPolicy=null,this._tenantPasswordPolicies={},this._resolvePersistenceManagerAvailable=void 0,this.lastNotifiedUid=void 0,this.languageCode=null,this.tenantId=null,this.settings={appVerificationDisabledForTesting:!1},this.frameworks=[],this.name=e.name,this.clientVersion=s.sdkClientVersion,this._persistenceManagerAvailable=new Promise(i=>this._resolvePersistenceManagerAvailable=i)}_initializeWithPersistence(e,r){return r&&(this._popupRedirectResolver=Me(r)),this._initializationPromise=this.queue(async()=>{var n,s,i;if(!this._deleted&&(this.persistenceManager=await kt.create(this,e),(n=this._resolvePersistenceManagerAvailable)==null||n.call(this),!this._deleted)){if((s=this._popupRedirectResolver)!=null&&s._shouldInitProactively)try{await this._popupRedirectResolver._initialize(this)}catch{}await this.initializeCurrentUser(r),this.lastNotifiedUid=((i=this.currentUser)==null?void 0:i.uid)||null,!this._deleted&&(this._isInitialized=!0)}}),this._initializationPromise}async _onStorageEvent(){if(this._deleted)return;const e=await this.assertedPersistence.getCurrentUser();if(!(!this.currentUser&&!e)){if(this.currentUser&&e&&this.currentUser.uid===e.uid){this._currentUser._assign(e),await this.currentUser.getIdToken();return}await this._updateCurrentUser(e,!0)}}async initializeCurrentUserFromIdToken(e){try{const r=await Or(this,{idToken:e}),n=await ke._fromGetAccountInfoResponse(this,r,e);await this.directlySetCurrentUser(n)}catch(r){console.warn("FirebaseServerApp could not login user with provided authIdToken: ",r),await this.directlySetCurrentUser(null)}}async initializeCurrentUser(e){var i;if(ie(this.app)){const a=this.app.settings.authIdToken;return a?new Promise(o=>{setTimeout(()=>this.initializeCurrentUserFromIdToken(a).then(o,o))}):this.directlySetCurrentUser(null)}const r=await this.assertedPersistence.getCurrentUser();let n=r,s=!1;if(e&&this.config.authDomain){await this.getOrInitRedirectPersistenceManager();const a=(i=this.redirectUser)==null?void 0:i._redirectEventId,o=n==null?void 0:n._redirectEventId,c=await this.tryRedirectSignIn(e);(!a||a===o)&&(c!=null&&c.user)&&(n=c.user,s=!0)}if(!n)return this.directlySetCurrentUser(null);if(!n._redirectEventId){if(s)try{await this.beforeStateQueue.runMiddleware(n)}catch(a){n=r,this._popupRedirectResolver._overrideRedirectResult(this,()=>Promise.reject(a))}return n?this.reloadAndSetCurrentUserOrClear(n):this.directlySetCurrentUser(null)}return _(this._popupRedirectResolver,this,"argument-error"),await this.getOrInitRedirectPersistenceManager(),this.redirectUser&&this.redirectUser._redirectEventId===n._redirectEventId?this.directlySetCurrentUser(n):this.reloadAndSetCurrentUserOrClear(n)}async tryRedirectSignIn(e){let r=null;try{r=await this._popupRedirectResolver._completeRedirectFn(this,e,!0)}catch{await this._setRedirectUser(null)}return r}async reloadAndSetCurrentUserOrClear(e){try{await nr(e)}catch(r){if((r==null?void 0:r.code)!=="auth/network-request-failed")return this.directlySetCurrentUser(null)}return this.directlySetCurrentUser(e)}useDeviceLanguage(){this.languageCode=bp()}async _delete(){this._deleted=!0}async updateCurrentUser(e){if(ie(this.app))return Promise.reject(me(this));const r=e?W(e):null;return r&&_(r.auth.config.apiKey===this.config.apiKey,this,"invalid-user-token"),this._updateCurrentUser(r&&r._clone(this))}async _updateCurrentUser(e,r=!1){if(!this._deleted)return e&&_(this.tenantId===e.tenantId,this,"tenant-id-mismatch"),r||await this.beforeStateQueue.runMiddleware(e),this.queue(async()=>{await this.directlySetCurrentUser(e),this.notifyAuthListeners()})}async signOut(){return ie(this.app)?Promise.reject(me(this)):(await this.beforeStateQueue.runMiddleware(null),(this.redirectPersistenceManager||this._popupRedirectResolver)&&await this._setRedirectUser(null),this._updateCurrentUser(null,!0))}setPersistence(e){return ie(this.app)?Promise.reject(me(this)):this.queue(async()=>{await this.assertedPersistence.setPersistence(Me(e))})}_getRecaptchaConfig(){return this.tenantId==null?this._agentRecaptchaConfig:this._tenantRecaptchaConfigs[this.tenantId]}async validatePassword(e){this._getPasswordPolicyInternal()||await this._updatePasswordPolicy();const r=this._getPasswordPolicyInternal();return r.schemaVersion!==this.EXPECTED_PASSWORD_POLICY_SCHEMA_VERSION?Promise.reject(this._errorFactory.create("unsupported-password-policy-schema-version",{})):r.validatePassword(e)}_getPasswordPolicyInternal(){return this.tenantId===null?this._projectPasswordPolicy:this._tenantPasswordPolicies[this.tenantId]}async _updatePasswordPolicy(){const e=await Mp(this),r=new Fp(e);this.tenantId===null?this._projectPasswordPolicy=r:this._tenantPasswordPolicies[this.tenantId]=r}_getPersistenceType(){return this.assertedPersistence.persistence.type}_getPersistence(){return this.assertedPersistence.persistence}_updateErrorMap(e){this._errorFactory=new bt("auth","Firebase",e())}onAuthStateChanged(e,r,n){return this.registerStateListener(this.authStateSubscription,e,r,n)}beforeAuthStateChanged(e,r){return this.beforeStateQueue.pushCallback(e,r)}onIdTokenChanged(e,r,n){return this.registerStateListener(this.idTokenSubscription,e,r,n)}authStateReady(){return new Promise((e,r)=>{if(this.currentUser)e();else{const n=this.onAuthStateChanged(()=>{n(),e()},r)}})}async revokeAccessToken(e){if(this.currentUser){const r=await this.currentUser.getIdToken(),n={providerId:"apple.com",tokenType:"ACCESS_TOKEN",token:e,idToken:r};this.tenantId!=null&&(n.tenantId=this.tenantId),await Np(this,n)}}toJSON(){var e;return{apiKey:this.config.apiKey,authDomain:this.config.authDomain,appName:this.name,currentUser:(e=this._currentUser)==null?void 0:e.toJSON()}}async _setRedirectUser(e,r){const n=await this.getOrInitRedirectPersistenceManager(r);return e===null?n.removeCurrentUser():n.setCurrentUser(e)}async getOrInitRedirectPersistenceManager(e){if(!this.redirectPersistenceManager){const r=e&&Me(e)||this._popupRedirectResolver;_(r,this,"argument-error"),this.redirectPersistenceManager=await kt.create(this,[Me(r._redirectPersistence)],"redirectUser"),this.redirectUser=await this.redirectPersistenceManager.getCurrentUser()}return this.redirectPersistenceManager}async _redirectUserForId(e){var r,n;return this._isInitialized&&await this.queue(async()=>{}),((r=this._currentUser)==null?void 0:r._redirectEventId)===e?this._currentUser:((n=this.redirectUser)==null?void 0:n._redirectEventId)===e?this.redirectUser:null}async _persistUserIfCurrent(e){if(e===this.currentUser)return this.queue(async()=>this.directlySetCurrentUser(e))}_notifyListenersIfCurrent(e){e===this.currentUser&&this.notifyAuthListeners()}_key(){return`${this.config.authDomain}:${this.config.apiKey}:${this.name}`}_startProactiveRefresh(){this.isProactiveRefreshEnabled=!0,this.currentUser&&this._currentUser._startProactiveRefresh()}_stopProactiveRefresh(){this.isProactiveRefreshEnabled=!1,this.currentUser&&this._currentUser._stopProactiveRefresh()}get _currentUser(){return this.currentUser}notifyAuthListeners(){var r;if(!this._isInitialized)return;this.idTokenSubscription.next(this.currentUser);const e=((r=this.currentUser)==null?void 0:r.uid)??null;this.lastNotifiedUid!==e&&(this.lastNotifiedUid=e,this.authStateSubscription.next(this.currentUser))}registerStateListener(e,r,n,s){if(this._deleted)return()=>{};const i=typeof r=="function"?r:r.next.bind(r);let a=!1;const o=this._isInitialized?Promise.resolve():this._initializationPromise;if(_(o,this,"internal-error"),o.then(()=>{a||i(this.currentUser)}),typeof r=="function"){const c=e.addObserver(r,n,s);return()=>{a=!0,c()}}else{const c=e.addObserver(r);return()=>{a=!0,c()}}}async directlySetCurrentUser(e){this.currentUser&&this.currentUser!==e&&this._currentUser._stopProactiveRefresh(),e&&this.isProactiveRefreshEnabled&&e._startProactiveRefresh(),this.currentUser=e,e?await this.assertedPersistence.setCurrentUser(e):await this.assertedPersistence.removeCurrentUser()}queue(e){return this.operations=this.operations.then(e,e),this.operations}get assertedPersistence(){return _(this.persistenceManager,this,"internal-error"),this.persistenceManager}_logFramework(e){!e||this.frameworks.includes(e)||(this.frameworks.push(e),this.frameworks.sort(),this.clientVersion=ao(this.config.clientPlatform,this._getFrameworks()))}_getFrameworks(){return this.frameworks}async _getAdditionalHeaders(){var s;const e={"X-Client-Version":this.clientVersion};this.app.options.appId&&(e["X-Firebase-gmpid"]=this.app.options.appId);const r=await((s=this.heartbeatServiceProvider.getImmediate({optional:!0}))==null?void 0:s.getHeartbeatsHeader());r&&(e["X-Firebase-Client"]=r);const n=await this._getAppCheckToken();return n&&(e["X-Firebase-AppCheck"]=n),e}async _getAppCheckToken(){var r;if(ie(this.app)&&this.app.settings.appCheckToken)return this.app.settings.appCheckToken;const e=await((r=this.appCheckServiceProvider.getImmediate({optional:!0}))==null?void 0:r.getToken());return e!=null&&e.error&&gp(`Error while retrieving App Check token: ${e.error}`),e==null?void 0:e.token}}function ae(t){return W(t)}class fi{constructor(e){this.auth=e,this.observer=null,this.addObserver=Zu(r=>this.observer=r)}get next(){return _(this.observer,this.auth,"internal-error"),this.observer.next.bind(this.observer)}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */let hr={async loadJS(){throw new Error("Unable to load external scripts")},recaptchaV2Script:"",recaptchaEnterpriseScript:"",gapiScript:""};function Vp(t){hr=t}function is(t){return hr.loadJS(t)}function $p(){return hr.recaptchaV2Script}function qp(){return hr.recaptchaEnterpriseScript}function Wp(){return hr.gapiScript}function oo(t){return`__${t}${Math.floor(Math.random()*1e6)}`}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Hp=500,zp=6e4,Tr=1e12;class Gp{constructor(e){this.auth=e,this.counter=Tr,this._widgets=new Map}render(e,r){const n=this.counter;return this._widgets.set(n,new Yp(e,this.auth.name,r||{})),this.counter++,n}reset(e){var n;const r=e||Tr;(n=this._widgets.get(r))==null||n.delete(),this._widgets.delete(r)}getResponse(e){var n;const r=e||Tr;return((n=this._widgets.get(r))==null?void 0:n.getResponse())||""}async execute(e){var n;const r=e||Tr;return(n=this._widgets.get(r))==null||n.execute(),""}}class Kp{constructor(){this.enterprise=new Xp}ready(e){e()}execute(e,r){return Promise.resolve("token")}render(e,r){return""}}class Xp{ready(e){e()}execute(e,r){return Promise.resolve("token")}render(e,r){return""}}class Yp{constructor(e,r,n){this.params=n,this.timerId=null,this.deleted=!1,this.responseToken=null,this.clickHandler=()=>{this.execute()};const s=typeof e=="string"?document.getElementById(e):e;_(s,"argument-error",{appName:r}),this.container=s,this.isVisible=this.params.size!=="invisible",this.isVisible?this.execute():this.container.addEventListener("click",this.clickHandler)}getResponse(){return this.checkIfDeleted(),this.responseToken}delete(){this.checkIfDeleted(),this.deleted=!0,this.timerId&&(clearTimeout(this.timerId),this.timerId=null),this.container.removeEventListener("click",this.clickHandler)}execute(){this.checkIfDeleted(),!this.timerId&&(this.timerId=window.setTimeout(()=>{this.responseToken=Jp(50);const{callback:e,"expired-callback":r}=this.params;if(e)try{e(this.responseToken)}catch{}this.timerId=window.setTimeout(()=>{if(this.timerId=null,this.responseToken=null,r)try{r()}catch{}this.isVisible&&this.execute()},zp)},Hp))}checkIfDeleted(){if(this.deleted)throw new Error("reCAPTCHA mock was already deleted!")}}function Jp(t){const e=[],r="1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";for(let n=0;n<t;n++)e.push(r.charAt(Math.floor(Math.random()*r.length)));return e.join("")}const Zp="recaptcha-enterprise",Jt="NO_RECAPTCHA";class co{constructor(e){this.type=Zp,this.auth=ae(e)}async verify(e="verify",r=!1){async function n(i){if(!r){if(i.tenantId==null&&i._agentRecaptchaConfig!=null)return i._agentRecaptchaConfig.siteKey;if(i.tenantId!=null&&i._tenantRecaptchaConfigs[i.tenantId]!==void 0)return i._tenantRecaptchaConfigs[i.tenantId].siteKey}return new Promise(async(a,o)=>{Xa(i,{clientType:"CLIENT_TYPE_WEB",version:"RECAPTCHA_ENTERPRISE"}).then(c=>{if(c.recaptchaKey===void 0)o(new Error("recaptcha Enterprise site key undefined"));else{const l=new Ka(c);return i.tenantId==null?i._agentRecaptchaConfig=l:i._tenantRecaptchaConfigs[i.tenantId]=l,a(l.siteKey)}}).catch(c=>{o(c)})})}function s(i,a,o){const c=window.grecaptcha;li(c)?c.enterprise.ready(()=>{c.enterprise.execute(i,{action:e}).then(l=>{a(l)}).catch(()=>{a(Jt)})}):o(Error("No reCAPTCHA enterprise script loaded."))}return this.auth.settings.appVerificationDisabledForTesting?new Kp().execute("siteKey",{action:"verify"}):new Promise((i,a)=>{n(this.auth).then(o=>{if(!r&&li(window.grecaptcha))s(o,i,a);else{if(typeof window>"u"){a(new Error("RecaptchaVerifier is only supported in browser"));return}let c=qp();c.length!==0&&(c+=o),is(c).then(()=>{s(o,i,a)}).catch(l=>{a(l)})}}).catch(o=>{a(o)})})}}async function Wt(t,e,r,n=!1,s=!1){const i=new co(t);let a;if(s)a=Jt;else try{a=await i.verify(r)}catch{a=await i.verify(r,!0)}const o={...e};if(r==="mfaSmsEnrollment"||r==="mfaSmsSignIn"){if("phoneEnrollmentInfo"in o){const c=o.phoneEnrollmentInfo.phoneNumber,l=o.phoneEnrollmentInfo.recaptchaToken;Object.assign(o,{phoneEnrollmentInfo:{phoneNumber:c,recaptchaToken:l,captchaResponse:a,clientType:"CLIENT_TYPE_WEB",recaptchaVersion:"RECAPTCHA_ENTERPRISE"}})}else if("phoneSignInInfo"in o){const c=o.phoneSignInInfo.recaptchaToken;Object.assign(o,{phoneSignInInfo:{recaptchaToken:c,captchaResponse:a,clientType:"CLIENT_TYPE_WEB",recaptchaVersion:"RECAPTCHA_ENTERPRISE"}})}return o}return n?Object.assign(o,{captchaResp:a}):Object.assign(o,{captchaResponse:a}),Object.assign(o,{clientType:"CLIENT_TYPE_WEB"}),Object.assign(o,{recaptchaVersion:"RECAPTCHA_ENTERPRISE"}),o}async function nt(t,e,r,n,s){var i,a;if(s==="EMAIL_PASSWORD_PROVIDER")if((i=t._getRecaptchaConfig())!=null&&i.isProviderEnabled("EMAIL_PASSWORD_PROVIDER")){const o=await Wt(t,e,r,r==="getOobCode");return n(t,o)}else return n(t,e).catch(async o=>{if(o.code==="auth/missing-recaptcha-token"){console.log(`${r} is protected by reCAPTCHA Enterprise for this project. Automatically triggering the reCAPTCHA flow and restarting the flow.`);const c=await Wt(t,e,r,r==="getOobCode");return n(t,c)}else return Promise.reject(o)});else if(s==="PHONE_PROVIDER")if((a=t._getRecaptchaConfig())!=null&&a.isProviderEnabled("PHONE_PROVIDER")){const o=await Wt(t,e,r);return n(t,o).catch(async c=>{var l;if(((l=t._getRecaptchaConfig())==null?void 0:l.getProviderEnforcementState("PHONE_PROVIDER"))==="AUDIT"&&(c.code==="auth/missing-recaptcha-token"||c.code==="auth/invalid-app-credential")){console.log(`Failed to verify with reCAPTCHA Enterprise. Automatically triggering the reCAPTCHA v2 flow to complete the ${r} flow.`);const u=await Wt(t,e,r,!1,!0);return n(t,u)}return Promise.reject(c)})}else{const o=await Wt(t,e,r,!1,!0);return n(t,o)}else return Promise.reject(s+" provider is not supported.")}async function Qp(t){const e=ae(t),r=await Xa(e,{clientType:"CLIENT_TYPE_WEB",version:"RECAPTCHA_ENTERPRISE"}),n=new Ka(r);e.tenantId==null?e._agentRecaptchaConfig=n:e._tenantRecaptchaConfigs[e.tenantId]=n,n.isAnyProviderEnabled()&&new co(e).verify()}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ef(t,e){const r=lr(t,"auth");if(r.isInitialized()){const s=r.getImmediate(),i=r.getOptions();if(Pt(i,e??{}))return s;ve(s,"already-initialized")}return r.initialize({options:e})}function tf(t,e){const r=(e==null?void 0:e.persistence)||[],n=(Array.isArray(r)?r:[r]).map(Me);e!=null&&e.errorMap&&t._updateErrorMap(e.errorMap),t._initializeWithPersistence(n,e==null?void 0:e.popupRedirectResolver)}function rf(t,e,r){const n=ae(t);_(/^https?:\/\//.test(e),n,"invalid-emulator-scheme");const s=!!(r!=null&&r.disableWarnings),i=lo(e),{host:a,port:o}=nf(e),c=o===null?"":`:${o}`,l={url:`${i}//${a}${c}/`},u=Object.freeze({host:a,port:o,protocol:i.replace(":",""),options:Object.freeze({disableWarnings:s})});if(!n._canInitEmulator){_(n.config.emulator&&n.emulatorConfig,n,"emulator-config-failed"),_(Pt(l,n.config.emulator)&&Pt(u,n.emulatorConfig),n,"emulator-config-failed");return}n.config.emulator=l,n.emulatorConfig=u,n.settings.appVerificationDisabledForTesting=!0,Zn(a)?ih(`${i}//${a}${c}`):sf()}function lo(t){const e=t.indexOf(":");return e<0?"":t.substr(0,e+1)}function nf(t){const e=lo(t),r=/(\/\/)?([^?#/]+)/.exec(t.substr(e.length));if(!r)return{host:"",port:null};const n=r[2].split("@").pop()||"",s=/^(\[[^\]]+\])(:|$)/.exec(n);if(s){const i=s[1];return{host:i,port:mi(n.substr(i.length+1))}}else{const[i,a]=n.split(":");return{host:i,port:mi(a)}}}function mi(t){if(!t)return null;const e=Number(t);return isNaN(e)?null:e}function sf(){function t(){const e=document.createElement("p"),r=e.style;e.innerText="Running in emulator mode. Do not use with production credentials.",r.position="fixed",r.width="100%",r.backgroundColor="#ffffff",r.border=".1em solid #000000",r.color="#b50000",r.bottom="0px",r.left="0px",r.margin="0px",r.zIndex="10000",r.textAlign="center",e.classList.add("firebase-emulator-warning"),document.body.appendChild(e)}typeof console<"u"&&typeof console.info=="function"&&console.info("WARNING: You are using the Auth Emulator, which is intended for local testing only.  Do not use with production credentials."),typeof window<"u"&&typeof document<"u"&&(document.readyState==="loading"?window.addEventListener("DOMContentLoaded",t):t())}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class qr{constructor(e,r){this.providerId=e,this.signInMethod=r}toJSON(){return Le("not implemented")}_getIdTokenResponse(e){return Le("not implemented")}_linkToIdToken(e,r){return Le("not implemented")}_getReauthenticationResolver(e){return Le("not implemented")}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function af(t,e){return ne(t,"POST","/v1/accounts:resetPassword",re(t,e))}async function of(t,e){return ne(t,"POST","/v1/accounts:update",e)}async function cf(t,e){return ne(t,"POST","/v1/accounts:signUp",e)}async function lf(t,e){return ne(t,"POST","/v1/accounts:update",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function df(t,e){return He(t,"POST","/v1/accounts:signInWithPassword",re(t,e))}async function Wr(t,e){return ne(t,"POST","/v1/accounts:sendOobCode",re(t,e))}async function uf(t,e){return Wr(t,e)}async function hf(t,e){return Wr(t,e)}async function pf(t,e){return Wr(t,e)}async function ff(t,e){return Wr(t,e)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function mf(t,e){return He(t,"POST","/v1/accounts:signInWithEmailLink",re(t,e))}async function gf(t,e){return He(t,"POST","/v1/accounts:signInWithEmailLink",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class sr extends qr{constructor(e,r,n,s=null){super("password",n),this._email=e,this._password=r,this._tenantId=s}static _fromEmailAndPassword(e,r){return new sr(e,r,"password")}static _fromEmailAndCode(e,r,n=null){return new sr(e,r,"emailLink",n)}toJSON(){return{email:this._email,password:this._password,signInMethod:this.signInMethod,tenantId:this._tenantId}}static fromJSON(e){const r=typeof e=="string"?JSON.parse(e):e;if(r!=null&&r.email&&(r!=null&&r.password)){if(r.signInMethod==="password")return this._fromEmailAndPassword(r.email,r.password);if(r.signInMethod==="emailLink")return this._fromEmailAndCode(r.email,r.password,r.tenantId)}return null}async _getIdTokenResponse(e){switch(this.signInMethod){case"password":const r={returnSecureToken:!0,email:this._email,password:this._password,clientType:"CLIENT_TYPE_WEB"};return nt(e,r,"signInWithPassword",df,"EMAIL_PASSWORD_PROVIDER");case"emailLink":return mf(e,{email:this._email,oobCode:this._password});default:ve(e,"internal-error")}}async _linkToIdToken(e,r){switch(this.signInMethod){case"password":const n={idToken:r,returnSecureToken:!0,email:this._email,password:this._password,clientType:"CLIENT_TYPE_WEB"};return nt(e,n,"signUpPassword",cf,"EMAIL_PASSWORD_PROVIDER");case"emailLink":return gf(e,{idToken:r,email:this._email,oobCode:this._password});default:ve(e,"internal-error")}}_getReauthenticationResolver(e){return this._getIdTokenResponse(e)}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function xt(t,e){return He(t,"POST","/v1/accounts:signInWithIdp",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const yf="http://localhost";class $e extends qr{constructor(){super(...arguments),this.pendingToken=null}static _fromParams(e){const r=new $e(e.providerId,e.signInMethod);return e.idToken||e.accessToken?(e.idToken&&(r.idToken=e.idToken),e.accessToken&&(r.accessToken=e.accessToken),e.nonce&&!e.pendingToken&&(r.nonce=e.nonce),e.pendingToken&&(r.pendingToken=e.pendingToken)):e.oauthToken&&e.oauthTokenSecret?(r.accessToken=e.oauthToken,r.secret=e.oauthTokenSecret):ve("argument-error"),r}toJSON(){return{idToken:this.idToken,accessToken:this.accessToken,secret:this.secret,nonce:this.nonce,pendingToken:this.pendingToken,providerId:this.providerId,signInMethod:this.signInMethod}}static fromJSON(e){const r=typeof e=="string"?JSON.parse(e):e,{providerId:n,signInMethod:s,...i}=r;if(!n||!s)return null;const a=new $e(n,s);return a.idToken=i.idToken||void 0,a.accessToken=i.accessToken||void 0,a.secret=i.secret,a.nonce=i.nonce,a.pendingToken=i.pendingToken||null,a}_getIdTokenResponse(e){const r=this.buildRequest();return xt(e,r)}_linkToIdToken(e,r){const n=this.buildRequest();return n.idToken=r,xt(e,n)}_getReauthenticationResolver(e){const r=this.buildRequest();return r.autoCreate=!1,xt(e,r)}buildRequest(){const e={requestUri:yf,returnSecureToken:!0};if(this.pendingToken)e.pendingToken=this.pendingToken;else{const r={};this.idToken&&(r.id_token=this.idToken),this.accessToken&&(r.access_token=this.accessToken),this.secret&&(r.oauth_token_secret=this.secret),r.providerId=this.providerId,this.nonce&&!this.pendingToken&&(r.nonce=this.nonce),e.postBody=Ot(r)}return e}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function gi(t,e){return ne(t,"POST","/v1/accounts:sendVerificationCode",re(t,e))}async function bf(t,e){return He(t,"POST","/v1/accounts:signInWithPhoneNumber",re(t,e))}async function wf(t,e){const r=await He(t,"POST","/v1/accounts:signInWithPhoneNumber",re(t,e));if(r.temporaryProof)throw Gt(t,"account-exists-with-different-credential",r);return r}const vf={USER_NOT_FOUND:"user-not-found"};async function _f(t,e){const r={...e,operation:"REAUTH"};return He(t,"POST","/v1/accounts:signInWithPhoneNumber",re(t,r),vf)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Zt extends qr{constructor(e){super("phone","phone"),this.params=e}static _fromVerification(e,r){return new Zt({verificationId:e,verificationCode:r})}static _fromTokenResponse(e,r){return new Zt({phoneNumber:e,temporaryProof:r})}_getIdTokenResponse(e){return bf(e,this._makeVerificationRequest())}_linkToIdToken(e,r){return wf(e,{idToken:r,...this._makeVerificationRequest()})}_getReauthenticationResolver(e){return _f(e,this._makeVerificationRequest())}_makeVerificationRequest(){const{temporaryProof:e,phoneNumber:r,verificationId:n,verificationCode:s}=this.params;return e&&r?{temporaryProof:e,phoneNumber:r}:{sessionInfo:n,code:s}}toJSON(){const e={providerId:this.providerId};return this.params.phoneNumber&&(e.phoneNumber=this.params.phoneNumber),this.params.temporaryProof&&(e.temporaryProof=this.params.temporaryProof),this.params.verificationCode&&(e.verificationCode=this.params.verificationCode),this.params.verificationId&&(e.verificationId=this.params.verificationId),e}static fromJSON(e){typeof e=="string"&&(e=JSON.parse(e));const{verificationId:r,verificationCode:n,phoneNumber:s,temporaryProof:i}=e;return!n&&!r&&!s&&!i?null:new Zt({verificationId:r,verificationCode:n,phoneNumber:s,temporaryProof:i})}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Tf(t){switch(t){case"recoverEmail":return"RECOVER_EMAIL";case"resetPassword":return"PASSWORD_RESET";case"signIn":return"EMAIL_SIGNIN";case"verifyEmail":return"VERIFY_EMAIL";case"verifyAndChangeEmail":return"VERIFY_AND_CHANGE_EMAIL";case"revertSecondFactorAddition":return"REVERT_SECOND_FACTOR_ADDITION";default:return null}}function Sf(t){const e=Ht(zt(t)).link,r=e?Ht(zt(e)).deep_link_id:null,n=Ht(zt(t)).deep_link_id;return(n?Ht(zt(n)).link:null)||n||r||e||t}class Hr{constructor(e){const r=Ht(zt(e)),n=r.apiKey??null,s=r.oobCode??null,i=Tf(r.mode??null);_(n&&s&&i,"argument-error"),this.apiKey=n,this.operation=i,this.code=s,this.continueUrl=r.continueUrl??null,this.languageCode=r.lang??null,this.tenantId=r.tenantId??null}static parseLink(e){const r=Sf(e);try{return new Hr(r)}catch{return null}}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class wt{constructor(){this.providerId=wt.PROVIDER_ID}static credential(e,r){return sr._fromEmailAndPassword(e,r)}static credentialWithLink(e,r){const n=Hr.parseLink(r);return _(n,"argument-error"),sr._fromEmailAndCode(e,n.code,n.tenantId)}}wt.PROVIDER_ID="password";wt.EMAIL_PASSWORD_SIGN_IN_METHOD="password";wt.EMAIL_LINK_SIGN_IN_METHOD="emailLink";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ut{constructor(e){this.providerId=e,this.defaultLanguageCode=null,this.customParameters={}}setDefaultLanguage(e){this.defaultLanguageCode=e}setCustomParameters(e){return this.customParameters=e,this}getCustomParameters(){return this.customParameters}}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Lt extends Ut{constructor(){super(...arguments),this.scopes=[]}addScope(e){return this.scopes.includes(e)||this.scopes.push(e),this}getScopes(){return[...this.scopes]}}class Rr extends Lt{static credentialFromJSON(e){const r=typeof e=="string"?JSON.parse(e):e;return _("providerId"in r&&"signInMethod"in r,"argument-error"),$e._fromParams(r)}credential(e){return this._credential({...e,nonce:e.rawNonce})}_credential(e){return _(e.idToken||e.accessToken,"argument-error"),$e._fromParams({...e,providerId:this.providerId,signInMethod:this.providerId})}static credentialFromResult(e){return Rr.oauthCredentialFromTaggedObject(e)}static credentialFromError(e){return Rr.oauthCredentialFromTaggedObject(e.customData||{})}static oauthCredentialFromTaggedObject({_tokenResponse:e}){if(!e)return null;const{oauthIdToken:r,oauthAccessToken:n,oauthTokenSecret:s,pendingToken:i,nonce:a,providerId:o}=e;if(!n&&!s&&!r&&!i||!o)return null;try{return new Rr(o)._credential({idToken:r,accessToken:n,nonce:a,pendingToken:i})}catch{return null}}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ze extends Lt{constructor(){super("facebook.com")}static credential(e){return $e._fromParams({providerId:Ze.PROVIDER_ID,signInMethod:Ze.FACEBOOK_SIGN_IN_METHOD,accessToken:e})}static credentialFromResult(e){return Ze.credentialFromTaggedObject(e)}static credentialFromError(e){return Ze.credentialFromTaggedObject(e.customData||{})}static credentialFromTaggedObject({_tokenResponse:e}){if(!e||!("oauthAccessToken"in e)||!e.oauthAccessToken)return null;try{return Ze.credential(e.oauthAccessToken)}catch{return null}}}Ze.FACEBOOK_SIGN_IN_METHOD="facebook.com";Ze.PROVIDER_ID="facebook.com";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ee extends Lt{constructor(){super("google.com"),this.addScope("profile")}static credential(e,r){return $e._fromParams({providerId:Ee.PROVIDER_ID,signInMethod:Ee.GOOGLE_SIGN_IN_METHOD,idToken:e,accessToken:r})}static credentialFromResult(e){return Ee.credentialFromTaggedObject(e)}static credentialFromError(e){return Ee.credentialFromTaggedObject(e.customData||{})}static credentialFromTaggedObject({_tokenResponse:e}){if(!e)return null;const{oauthIdToken:r,oauthAccessToken:n}=e;if(!r&&!n)return null;try{return Ee.credential(r,n)}catch{return null}}}Ee.GOOGLE_SIGN_IN_METHOD="google.com";Ee.PROVIDER_ID="google.com";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Qe extends Lt{constructor(){super("github.com")}static credential(e){return $e._fromParams({providerId:Qe.PROVIDER_ID,signInMethod:Qe.GITHUB_SIGN_IN_METHOD,accessToken:e})}static credentialFromResult(e){return Qe.credentialFromTaggedObject(e)}static credentialFromError(e){return Qe.credentialFromTaggedObject(e.customData||{})}static credentialFromTaggedObject({_tokenResponse:e}){if(!e||!("oauthAccessToken"in e)||!e.oauthAccessToken)return null;try{return Qe.credential(e.oauthAccessToken)}catch{return null}}}Qe.GITHUB_SIGN_IN_METHOD="github.com";Qe.PROVIDER_ID="github.com";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class et extends Lt{constructor(){super("twitter.com")}static credential(e,r){return $e._fromParams({providerId:et.PROVIDER_ID,signInMethod:et.TWITTER_SIGN_IN_METHOD,oauthToken:e,oauthTokenSecret:r})}static credentialFromResult(e){return et.credentialFromTaggedObject(e)}static credentialFromError(e){return et.credentialFromTaggedObject(e.customData||{})}static credentialFromTaggedObject({_tokenResponse:e}){if(!e)return null;const{oauthAccessToken:r,oauthTokenSecret:n}=e;if(!r||!n)return null;try{return et.credential(r,n)}catch{return null}}}et.TWITTER_SIGN_IN_METHOD="twitter.com";et.PROVIDER_ID="twitter.com";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function uo(t,e){return He(t,"POST","/v1/accounts:signUp",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ce{constructor(e){this.user=e.user,this.providerId=e.providerId,this._tokenResponse=e._tokenResponse,this.operationType=e.operationType}static async _fromIdTokenResponse(e,r,n,s=!1){const i=await ke._fromIdTokenResponse(e,n,s),a=yi(n);return new Ce({user:i,providerId:a,_tokenResponse:n,operationType:r})}static async _forOperation(e,r,n){await e._updateTokensIfNecessary(n,!0);const s=yi(n);return new Ce({user:e,providerId:s,_tokenResponse:n,operationType:r})}}function yi(t){return t.providerId?t.providerId:"phoneNumber"in t?"phone":null}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Mb(t){var s;if(ie(t.app))return Promise.reject(me(t));const e=ae(t);if(await e._initializationPromise,(s=e.currentUser)!=null&&s.isAnonymous)return new Ce({user:e.currentUser,providerId:null,operationType:"signIn"});const r=await uo(e,{returnSecureToken:!0}),n=await Ce._fromIdTokenResponse(e,"signIn",r,!0);return await e._updateCurrentUser(n.user),n}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ur extends We{constructor(e,r,n,s){super(r.code,r.message),this.operationType=n,this.user=s,Object.setPrototypeOf(this,Ur.prototype),this.customData={appName:e.name,tenantId:e.tenantId??void 0,_serverResponse:r.customData._serverResponse,operationType:n}}static _fromErrorAndOperation(e,r,n,s){return new Ur(e,r,n,s)}}function ho(t,e,r,n){return(e==="reauthenticate"?r._getReauthenticationResolver(t):r._getIdTokenResponse(t)).catch(i=>{throw i.code==="auth/multi-factor-auth-required"?Ur._fromErrorAndOperation(t,i,e,n):i})}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function po(t){return new Set(t.map(({providerId:e})=>e).filter(e=>!!e))}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function jb(t,e){const r=W(t);await zr(!0,r,e);const{providerUserInfo:n}=await Ep(r.auth,{idToken:await r.getIdToken(),deleteProvider:[e]}),s=po(n||[]);return r.providerData=r.providerData.filter(i=>s.has(i.providerId)),s.has("phone")||(r.phoneNumber=null),await r.auth._persistUserIfCurrent(r),r}async function fo(t,e,r=!1){const n=await pt(t,e._linkToIdToken(t.auth,await t.getIdToken()),r);return Ce._forOperation(t,"link",n)}async function zr(t,e,r){await nr(e);const n=po(e.providerData),s=t===!1?"provider-already-linked":"no-such-provider";_(n.has(r)===t,e.auth,s)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function If(t,e,r=!1){const{auth:n}=t;if(ie(n.app))return Promise.reject(me(n));const s="reauthenticate";try{const i=await pt(t,ho(n,s,e,t),r);_(i.idToken,n,"internal-error");const a=$r(i.idToken);_(a,n,"internal-error");const{sub:o}=a;return _(t.uid===o,n,"user-mismatch"),Ce._forOperation(t,s,i)}catch(i){throw(i==null?void 0:i.code)==="auth/user-not-found"&&ve(n,"user-mismatch"),i}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function mo(t,e,r=!1){if(ie(t.app))return Promise.reject(me(t));const n="signIn",s=await ho(t,n,e),i=await Ce._fromIdTokenResponse(t,n,s);return r||await t._updateCurrentUser(i.user),i}async function as(t,e){return mo(ae(t),e)}async function Af(t,e){const r=W(t);return await zr(!1,r,e.providerId),fo(r,e)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Ef(t,e){return He(t,"POST","/v1/accounts:signInWithCustomToken",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Fb(t,e){if(ie(t.app))return Promise.reject(me(t));const r=ae(t),n=await Ef(r,{token:e,returnSecureToken:!0}),s=await Ce._fromIdTokenResponse(r,"signIn",n);return await r._updateCurrentUser(s.user),s}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Gr(t,e,r){var n;_(((n=r.url)==null?void 0:n.length)>0,t,"invalid-continue-uri"),_(typeof r.dynamicLinkDomain>"u"||r.dynamicLinkDomain.length>0,t,"invalid-dynamic-link-domain"),_(typeof r.linkDomain>"u"||r.linkDomain.length>0,t,"invalid-hosting-link-domain"),e.continueUrl=r.url,e.dynamicLinkDomain=r.dynamicLinkDomain,e.linkDomain=r.linkDomain,e.canHandleCodeInApp=r.handleCodeInApp,r.iOS&&(_(r.iOS.bundleId.length>0,t,"missing-ios-bundle-id"),e.iOSBundleId=r.iOS.bundleId),r.android&&(_(r.android.packageName.length>0,t,"missing-android-pkg-name"),e.androidInstallApp=r.android.installApp,e.androidMinimumVersionCode=r.android.minimumVersion,e.androidPackageName=r.android.packageName)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function os(t){const e=ae(t);e._getPasswordPolicyInternal()&&await e._updatePasswordPolicy()}async function Bb(t,e,r){const n=ae(t),s={requestType:"PASSWORD_RESET",email:e,clientType:"CLIENT_TYPE_WEB"};r&&Gr(n,s,r),await nt(n,s,"getOobCode",hf,"EMAIL_PASSWORD_PROVIDER")}async function Vb(t,e,r){await af(W(t),{oobCode:e,newPassword:r}).catch(async n=>{throw n.code==="auth/password-does-not-meet-requirements"&&os(t),n})}async function $b(t,e){await lf(W(t),{oobCode:e})}async function qb(t,e,r){if(ie(t.app))return Promise.reject(me(t));const n=ae(t),a=await nt(n,{returnSecureToken:!0,email:e,password:r,clientType:"CLIENT_TYPE_WEB"},"signUpPassword",uo,"EMAIL_PASSWORD_PROVIDER").catch(c=>{throw c.code==="auth/password-does-not-meet-requirements"&&os(t),c}),o=await Ce._fromIdTokenResponse(n,"signIn",a);return await n._updateCurrentUser(o.user),o}function Wb(t,e,r){return ie(t.app)?Promise.reject(me(t)):as(W(t),wt.credential(e,r)).catch(async n=>{throw n.code==="auth/password-does-not-meet-requirements"&&os(t),n})}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Hb(t,e,r){const n=ae(t),s={requestType:"EMAIL_SIGNIN",email:e,clientType:"CLIENT_TYPE_WEB"};function i(a,o){_(o.handleCodeInApp,n,"argument-error"),o&&Gr(n,a,o)}i(s,r),await nt(n,s,"getOobCode",pf,"EMAIL_PASSWORD_PROVIDER")}function zb(t,e){const r=Hr.parseLink(e);return(r==null?void 0:r.operation)==="EMAIL_SIGNIN"}async function Gb(t,e,r){if(ie(t.app))return Promise.reject(me(t));const n=W(t),s=wt.credentialWithLink(e,r||rr());return _(s._tenantId===(n.tenantId||null),n,"tenant-id-mismatch"),as(n,s)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function kf(t,e){return ne(t,"POST","/v1/accounts:createAuthUri",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Kb(t,e){const r=rs()?rr():"http://localhost",n={identifier:e,continueUri:r},{signinMethods:s}=await kf(W(t),n);return s||[]}async function Xb(t,e){const r=W(t),s={requestType:"VERIFY_EMAIL",idToken:await t.getIdToken()};e&&Gr(r.auth,s,e);const{email:i}=await uf(r.auth,s);i!==t.email&&await t.reload()}async function Yb(t,e,r){const n=W(t),i={requestType:"VERIFY_AND_CHANGE_EMAIL",idToken:await t.getIdToken(),newEmail:e};r&&Gr(n.auth,i,r);const{email:a}=await ff(n.auth,i);a!==t.email&&await t.reload()}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function xf(t,e){return ne(t,"POST","/v1/accounts:update",e)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Jb(t,{displayName:e,photoURL:r}){if(e===void 0&&r===void 0)return;const n=W(t),i={idToken:await n.getIdToken(),displayName:e,photoUrl:r,returnSecureToken:!0},a=await pt(n,xf(n.auth,i));n.displayName=a.displayName||null,n.photoURL=a.photoUrl||null;const o=n.providerData.find(({providerId:c})=>c==="password");o&&(o.displayName=n.displayName,o.photoURL=n.photoURL),await n._updateTokensIfNecessary(a)}function Zb(t,e){const r=W(t);return ie(r.auth.app)?Promise.reject(me(r.auth)):go(r,e,null)}function Qb(t,e){return go(W(t),null,e)}async function go(t,e,r){const{auth:n}=t,i={idToken:await t.getIdToken(),returnSecureToken:!0};e&&(i.email=e),r&&(i.password=r);const a=await pt(t,of(n,i));await t._updateTokensIfNecessary(a,!0)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Rf(t){var s,i;if(!t)return null;const{providerId:e}=t,r=t.rawUserInfo?JSON.parse(t.rawUserInfo):{},n=t.isNewUser||t.kind==="identitytoolkit#SignupNewUserResponse";if(!e&&(t!=null&&t.idToken)){const a=(i=(s=$r(t.idToken))==null?void 0:s.firebase)==null?void 0:i.sign_in_provider;if(a){const o=a!=="anonymous"&&a!=="custom"?a:null;return new Rt(n,o)}}if(!e)return null;switch(e){case"facebook.com":return new Df(n,r);case"github.com":return new Pf(n,r);case"google.com":return new Cf(n,r);case"twitter.com":return new Nf(n,r,t.screenName||null);case"custom":case"anonymous":return new Rt(n,null);default:return new Rt(n,e,r)}}class Rt{constructor(e,r,n={}){this.isNewUser=e,this.providerId=r,this.profile=n}}class yo extends Rt{constructor(e,r,n,s){super(e,r,n),this.username=s}}class Df extends Rt{constructor(e,r){super(e,"facebook.com",r)}}class Pf extends yo{constructor(e,r){super(e,"github.com",r,typeof(r==null?void 0:r.login)=="string"?r==null?void 0:r.login:null)}}class Cf extends Rt{constructor(e,r){super(e,"google.com",r)}}class Nf extends yo{constructor(e,r,n){super(e,"twitter.com",r,n)}}function ew(t){const{user:e,_tokenResponse:r}=t;return e.isAnonymous&&!r?{providerId:null,isNewUser:!1,profile:null}:Rf(r)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Of(t,e){return W(t).setPersistence(e)}function Uf(t,e,r,n){return W(t).onIdTokenChanged(e,r,n)}function Lf(t,e,r){return W(t).beforeAuthStateChanged(e,r)}function tw(t,e){return ae(t).revokeAccessToken(e)}async function rw(t){return W(t).delete()}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function bi(t,e){return ne(t,"POST","/v2/accounts/mfaEnrollment:start",re(t,e))}const Lr="__sak";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class bo{constructor(e,r){this.storageRetriever=e,this.type=r}_isAvailable(){try{return this.storage?(this.storage.setItem(Lr,"1"),this.storage.removeItem(Lr),Promise.resolve(!0)):Promise.resolve(!1)}catch{return Promise.resolve(!1)}}_set(e,r){return this.storage.setItem(e,JSON.stringify(r)),Promise.resolve()}_get(e){const r=this.storage.getItem(e);return Promise.resolve(r?JSON.parse(r):null)}_remove(e){return this.storage.removeItem(e),Promise.resolve()}get storage(){return this.storageRetriever()}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Mf=1e3,jf=10;class wo extends bo{constructor(){super(()=>window.localStorage,"LOCAL"),this.boundEventHandler=(e,r)=>this.onStorageEvent(e,r),this.listeners={},this.localCache={},this.pollTimer=null,this.fallbackToPolling=io(),this._shouldAllowMigration=!0}forAllChangedKeys(e){for(const r of Object.keys(this.listeners)){const n=this.storage.getItem(r),s=this.localCache[r];n!==s&&e(r,s,n)}}onStorageEvent(e,r=!1){if(!e.key){this.forAllChangedKeys((a,o,c)=>{this.notifyListeners(a,c)});return}const n=e.key;r?this.detachListener():this.stopPolling();const s=()=>{const a=this.storage.getItem(n);!r&&this.localCache[n]===a||this.notifyListeners(n,a)},i=this.storage.getItem(n);Up()&&i!==e.newValue&&e.newValue!==e.oldValue?setTimeout(s,jf):s()}notifyListeners(e,r){this.localCache[e]=r;const n=this.listeners[e];if(n)for(const s of Array.from(n))s(r&&JSON.parse(r))}startPolling(){this.stopPolling(),this.pollTimer=setInterval(()=>{this.forAllChangedKeys((e,r,n)=>{this.onStorageEvent(new StorageEvent("storage",{key:e,oldValue:r,newValue:n}),!0)})},Mf)}stopPolling(){this.pollTimer&&(clearInterval(this.pollTimer),this.pollTimer=null)}attachListener(){window.addEventListener("storage",this.boundEventHandler)}detachListener(){window.removeEventListener("storage",this.boundEventHandler)}_addListener(e,r){Object.keys(this.listeners).length===0&&(this.fallbackToPolling?this.startPolling():this.attachListener()),this.listeners[e]||(this.listeners[e]=new Set,this.localCache[e]=this.storage.getItem(e)),this.listeners[e].add(r)}_removeListener(e,r){this.listeners[e]&&(this.listeners[e].delete(r),this.listeners[e].size===0&&delete this.listeners[e]),Object.keys(this.listeners).length===0&&(this.detachListener(),this.stopPolling())}async _set(e,r){await super._set(e,r),this.localCache[e]=JSON.stringify(r)}async _get(e){const r=await super._get(e);return this.localCache[e]=JSON.stringify(r),r}async _remove(e){await super._remove(e),delete this.localCache[e]}}wo.type="LOCAL";const vo=wo;/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class _o extends bo{constructor(){super(()=>window.sessionStorage,"SESSION")}_addListener(e,r){}_removeListener(e,r){}}_o.type="SESSION";const To=_o;/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ff(t){return Promise.all(t.map(async e=>{try{return{fulfilled:!0,value:await e}}catch(r){return{fulfilled:!1,reason:r}}}))}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Kr{constructor(e){this.eventTarget=e,this.handlersMap={},this.boundEventHandler=this.handleEvent.bind(this)}static _getInstance(e){const r=this.receivers.find(s=>s.isListeningto(e));if(r)return r;const n=new Kr(e);return this.receivers.push(n),n}isListeningto(e){return this.eventTarget===e}async handleEvent(e){const r=e,{eventId:n,eventType:s,data:i}=r.data,a=this.handlersMap[s];if(!(a!=null&&a.size))return;r.ports[0].postMessage({status:"ack",eventId:n,eventType:s});const o=Array.from(a).map(async l=>l(r.origin,i)),c=await Ff(o);r.ports[0].postMessage({status:"done",eventId:n,eventType:s,response:c})}_subscribe(e,r){Object.keys(this.handlersMap).length===0&&this.eventTarget.addEventListener("message",this.boundEventHandler),this.handlersMap[e]||(this.handlersMap[e]=new Set),this.handlersMap[e].add(r)}_unsubscribe(e,r){this.handlersMap[e]&&r&&this.handlersMap[e].delete(r),(!r||this.handlersMap[e].size===0)&&delete this.handlersMap[e],Object.keys(this.handlersMap).length===0&&this.eventTarget.removeEventListener("message",this.boundEventHandler)}}Kr.receivers=[];/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Xr(t="",e=10){let r="";for(let n=0;n<e;n++)r+=Math.floor(Math.random()*10);return t+r}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Bf{constructor(e){this.target=e,this.handlers=new Set}removeMessageHandler(e){e.messageChannel&&(e.messageChannel.port1.removeEventListener("message",e.onMessage),e.messageChannel.port1.close()),this.handlers.delete(e)}async _send(e,r,n=50){const s=typeof MessageChannel<"u"?new MessageChannel:null;if(!s)throw new Error("connection_unavailable");let i,a;return new Promise((o,c)=>{const l=Xr("",20);s.port1.start();const u=setTimeout(()=>{c(new Error("unsupported_event"))},n);a={messageChannel:s,onMessage(p){const f=p;if(f.data.eventId===l)switch(f.data.status){case"ack":clearTimeout(u),i=setTimeout(()=>{c(new Error("timeout"))},3e3);break;case"done":clearTimeout(i),o(f.data.response);break;default:clearTimeout(u),clearTimeout(i),c(new Error("invalid_response"));break}}},this.handlers.add(a),s.port1.addEventListener("message",a.onMessage),this.target.postMessage({eventType:e,eventId:l,data:r},[s.port2])}).finally(()=>{a&&this.removeMessageHandler(a)})}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ee(){return window}function Vf(t){ee().location.href=t}/**
 * @license
 * Copyright 2020 Google LLC.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function cs(){return typeof ee().WorkerGlobalScope<"u"&&typeof ee().importScripts=="function"}async function $f(){if(!(navigator!=null&&navigator.serviceWorker))return null;try{return(await navigator.serviceWorker.ready).active}catch{return null}}function qf(){var t;return((t=navigator==null?void 0:navigator.serviceWorker)==null?void 0:t.controller)||null}function Wf(){return cs()?self:null}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const So="firebaseLocalStorageDb",Hf=1,Mr="firebaseLocalStorage",Io="fbase_key";class pr{constructor(e){this.request=e}toPromise(){return new Promise((e,r)=>{this.request.addEventListener("success",()=>{e(this.request.result)}),this.request.addEventListener("error",()=>{r(this.request.error)})})}}function Yr(t,e){return t.transaction([Mr],e?"readwrite":"readonly").objectStore(Mr)}function zf(){const t=indexedDB.deleteDatabase(So);return new pr(t).toPromise()}function Bn(){const t=indexedDB.open(So,Hf);return new Promise((e,r)=>{t.addEventListener("error",()=>{r(t.error)}),t.addEventListener("upgradeneeded",()=>{const n=t.result;try{n.createObjectStore(Mr,{keyPath:Io})}catch(s){r(s)}}),t.addEventListener("success",async()=>{const n=t.result;n.objectStoreNames.contains(Mr)?e(n):(n.close(),await zf(),e(await Bn()))})})}async function wi(t,e,r){const n=Yr(t,!0).put({[Io]:e,value:r});return new pr(n).toPromise()}async function Gf(t,e){const r=Yr(t,!1).get(e),n=await new pr(r).toPromise();return n===void 0?null:n.value}function vi(t,e){const r=Yr(t,!0).delete(e);return new pr(r).toPromise()}const Kf=800,Xf=3;class Ao{constructor(){this.type="LOCAL",this._shouldAllowMigration=!0,this.listeners={},this.localCache={},this.pollTimer=null,this.pendingWrites=0,this.receiver=null,this.sender=null,this.serviceWorkerReceiverAvailable=!1,this.activeServiceWorker=null,this._workerInitializationPromise=this.initializeServiceWorkerMessaging().then(()=>{},()=>{})}async _openDb(){return this.db?this.db:(this.db=await Bn(),this.db)}async _withRetries(e){let r=0;for(;;)try{const n=await this._openDb();return await e(n)}catch(n){if(r++>Xf)throw n;this.db&&(this.db.close(),this.db=void 0)}}async initializeServiceWorkerMessaging(){return cs()?this.initializeReceiver():this.initializeSender()}async initializeReceiver(){this.receiver=Kr._getInstance(Wf()),this.receiver._subscribe("keyChanged",async(e,r)=>({keyProcessed:(await this._poll()).includes(r.key)})),this.receiver._subscribe("ping",async(e,r)=>["keyChanged"])}async initializeSender(){var r,n;if(this.activeServiceWorker=await $f(),!this.activeServiceWorker)return;this.sender=new Bf(this.activeServiceWorker);const e=await this.sender._send("ping",{},800);e&&(r=e[0])!=null&&r.fulfilled&&(n=e[0])!=null&&n.value.includes("keyChanged")&&(this.serviceWorkerReceiverAvailable=!0)}async notifyServiceWorker(e){if(!(!this.sender||!this.activeServiceWorker||qf()!==this.activeServiceWorker))try{await this.sender._send("keyChanged",{key:e},this.serviceWorkerReceiverAvailable?800:50)}catch{}}async _isAvailable(){try{if(!indexedDB)return!1;const e=await Bn();return await wi(e,Lr,"1"),await vi(e,Lr),!0}catch{}return!1}async _withPendingWrite(e){this.pendingWrites++;try{await e()}finally{this.pendingWrites--}}async _set(e,r){return this._withPendingWrite(async()=>(await this._withRetries(n=>wi(n,e,r)),this.localCache[e]=r,this.notifyServiceWorker(e)))}async _get(e){const r=await this._withRetries(n=>Gf(n,e));return this.localCache[e]=r,r}async _remove(e){return this._withPendingWrite(async()=>(await this._withRetries(r=>vi(r,e)),delete this.localCache[e],this.notifyServiceWorker(e)))}async _poll(){const e=await this._withRetries(s=>{const i=Yr(s,!1).getAll();return new pr(i).toPromise()});if(!e)return[];if(this.pendingWrites!==0)return[];const r=[],n=new Set;if(e.length!==0)for(const{fbase_key:s,value:i}of e)n.add(s),JSON.stringify(this.localCache[s])!==JSON.stringify(i)&&(this.notifyListeners(s,i),r.push(s));for(const s of Object.keys(this.localCache))this.localCache[s]&&!n.has(s)&&(this.notifyListeners(s,null),r.push(s));return r}notifyListeners(e,r){this.localCache[e]=r;const n=this.listeners[e];if(n)for(const s of Array.from(n))s(r)}startPolling(){this.stopPolling(),this.pollTimer=setInterval(async()=>this._poll(),Kf)}stopPolling(){this.pollTimer&&(clearInterval(this.pollTimer),this.pollTimer=null)}_addListener(e,r){Object.keys(this.listeners).length===0&&this.startPolling(),this.listeners[e]||(this.listeners[e]=new Set,this._get(e)),this.listeners[e].add(r)}_removeListener(e,r){this.listeners[e]&&(this.listeners[e].delete(r),this.listeners[e].size===0&&delete this.listeners[e]),Object.keys(this.listeners).length===0&&this.stopPolling()}}Ao.type="LOCAL";const Yf=Ao;/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function _i(t,e){return ne(t,"POST","/v2/accounts/mfaSignIn:start",re(t,e))}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const wn=oo("rcb"),Jf=new ur(3e4,6e4);class Zf{constructor(){var e;this.hostLanguage="",this.counter=0,this.librarySeparatelyLoaded=!!((e=ee().grecaptcha)!=null&&e.render)}load(e,r=""){return _(Qf(r),e,"argument-error"),this.shouldResolveImmediately(r)&&ci(ee().grecaptcha)?Promise.resolve(ee().grecaptcha):new Promise((n,s)=>{const i=ee().setTimeout(()=>{s(be(e,"network-request-failed"))},Jf.get());ee()[wn]=()=>{ee().clearTimeout(i),delete ee()[wn];const o=ee().grecaptcha;if(!o||!ci(o)){s(be(e,"internal-error"));return}const c=o.render;o.render=(l,u)=>{const p=c(l,u);return this.counter++,p},this.hostLanguage=r,n(o)};const a=`${$p()}?${Ot({onload:wn,render:"explicit",hl:r})}`;is(a).catch(()=>{clearTimeout(i),s(be(e,"internal-error"))})})}clearedOneInstance(){this.counter--}shouldResolveImmediately(e){var r;return!!((r=ee().grecaptcha)!=null&&r.render)&&(e===this.hostLanguage||this.counter>0||this.librarySeparatelyLoaded)}}function Qf(t){return t.length<=6&&/^\s*[a-zA-Z0-9\-]*\s*$/.test(t)}class em{async load(e){return new Gp(e)}clearedOneInstance(){}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Qt="recaptcha",tm={theme:"light",type:"image"};class nw{constructor(e,r,n={...tm}){this.parameters=n,this.type=Qt,this.destroyed=!1,this.widgetId=null,this.tokenChangeListeners=new Set,this.renderPromise=null,this.recaptcha=null,this.auth=ae(e),this.isInvisible=this.parameters.size==="invisible",_(typeof document<"u",this.auth,"operation-not-supported-in-this-environment");const s=typeof r=="string"?document.getElementById(r):r;_(s,this.auth,"argument-error"),this.container=s,this.parameters.callback=this.makeTokenCallback(this.parameters.callback),this._recaptchaLoader=this.auth.settings.appVerificationDisabledForTesting?new em:new Zf,this.validateStartingState()}async verify(){this.assertNotDestroyed();const e=await this.render(),r=this.getAssertedRecaptcha(),n=r.getResponse(e);return n||new Promise(s=>{const i=a=>{a&&(this.tokenChangeListeners.delete(i),s(a))};this.tokenChangeListeners.add(i),this.isInvisible&&r.execute(e)})}render(){try{this.assertNotDestroyed()}catch(e){return Promise.reject(e)}return this.renderPromise?this.renderPromise:(this.renderPromise=this.makeRenderPromise().catch(e=>{throw this.renderPromise=null,e}),this.renderPromise)}_reset(){this.assertNotDestroyed(),this.widgetId!==null&&this.getAssertedRecaptcha().reset(this.widgetId)}clear(){this.assertNotDestroyed(),this.destroyed=!0,this._recaptchaLoader.clearedOneInstance(),this.isInvisible||this.container.childNodes.forEach(e=>{this.container.removeChild(e)})}validateStartingState(){_(!this.parameters.sitekey,this.auth,"argument-error"),_(this.isInvisible||!this.container.hasChildNodes(),this.auth,"argument-error"),_(typeof document<"u",this.auth,"operation-not-supported-in-this-environment")}makeTokenCallback(e){return r=>{if(this.tokenChangeListeners.forEach(n=>n(r)),typeof e=="function")e(r);else if(typeof e=="string"){const n=ee()[e];typeof n=="function"&&n(r)}}}assertNotDestroyed(){_(!this.destroyed,this.auth,"internal-error")}async makeRenderPromise(){if(await this.init(),!this.widgetId){let e=this.container;if(!this.isInvisible){const r=document.createElement("div");e.appendChild(r),e=r}this.widgetId=this.getAssertedRecaptcha().render(e,this.parameters)}return this.widgetId}async init(){_(rs()&&!cs(),this.auth,"internal-error"),await rm(),this.recaptcha=await this._recaptchaLoader.load(this.auth,this.auth.languageCode||void 0);const e=await Ip(this.auth);_(e,this.auth,"internal-error"),this.parameters.sitekey=e}getAssertedRecaptcha(){return _(this.recaptcha,this.auth,"internal-error"),this.recaptcha}}function rm(){let t=null;return new Promise(e=>{if(document.readyState==="complete"){e();return}t=()=>e(),window.addEventListener("load",t)}).catch(e=>{throw t&&window.removeEventListener("load",t),e})}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Eo{constructor(e,r){this.verificationId=e,this.onConfirmation=r}confirm(e){const r=Zt._fromVerification(this.verificationId,e);return this.onConfirmation(r)}}async function sw(t,e,r){if(ie(t.app))return Promise.reject(me(t));const n=ae(t),s=await ko(n,e,W(r));return new Eo(s,i=>as(n,i))}async function iw(t,e,r){const n=W(t);await zr(!1,n,"phone");const s=await ko(n.auth,e,W(r));return new Eo(s,i=>Af(n,i))}async function ko(t,e,r){var n;if(!t._getRecaptchaConfig())try{await Qp(t)}catch{console.log("Failed to initialize reCAPTCHA Enterprise config. Triggering the reCAPTCHA v2 verification.")}try{let s;if(typeof e=="string"?s={phoneNumber:e}:s=e,"session"in s){const i=s.session;if("phoneNumber"in s){_(i.type==="enroll",t,"internal-error");const a={idToken:i.credential,phoneEnrollmentInfo:{phoneNumber:s.phoneNumber,clientType:"CLIENT_TYPE_WEB"}};return(await nt(t,a,"mfaSmsEnrollment",async(u,p)=>{if(p.phoneEnrollmentInfo.captchaResponse===Jt){_((r==null?void 0:r.type)===Qt,u,"argument-error");const f=await vn(u,p,r);return bi(u,f)}return bi(u,p)},"PHONE_PROVIDER").catch(u=>Promise.reject(u))).phoneSessionInfo.sessionInfo}else{_(i.type==="signin",t,"internal-error");const a=((n=s.multiFactorHint)==null?void 0:n.uid)||s.multiFactorUid;_(a,t,"missing-multi-factor-info");const o={mfaPendingCredential:i.credential,mfaEnrollmentId:a,phoneSignInInfo:{clientType:"CLIENT_TYPE_WEB"}};return(await nt(t,o,"mfaSmsSignIn",async(p,f)=>{if(f.phoneSignInInfo.captchaResponse===Jt){_((r==null?void 0:r.type)===Qt,p,"argument-error");const h=await vn(p,f,r);return _i(p,h)}return _i(p,f)},"PHONE_PROVIDER").catch(p=>Promise.reject(p))).phoneResponseInfo.sessionInfo}}else{const i={phoneNumber:s.phoneNumber,clientType:"CLIENT_TYPE_WEB"};return(await nt(t,i,"sendVerificationCode",async(l,u)=>{if(u.captchaResponse===Jt){_((r==null?void 0:r.type)===Qt,l,"argument-error");const p=await vn(l,u,r);return gi(l,p)}return gi(l,u)},"PHONE_PROVIDER").catch(l=>Promise.reject(l))).sessionInfo}}finally{r==null||r._reset()}}async function vn(t,e,r){_(r.type===Qt,t,"argument-error");const n=await r.verify();_(typeof n=="string",t,"argument-error");const s={...e};if("phoneEnrollmentInfo"in s){const i=s.phoneEnrollmentInfo.phoneNumber,a=s.phoneEnrollmentInfo.captchaResponse,o=s.phoneEnrollmentInfo.clientType,c=s.phoneEnrollmentInfo.recaptchaVersion;return Object.assign(s,{phoneEnrollmentInfo:{phoneNumber:i,recaptchaToken:n,captchaResponse:a,clientType:o,recaptchaVersion:c}}),s}else if("phoneSignInInfo"in s){const i=s.phoneSignInInfo.captchaResponse,a=s.phoneSignInInfo.clientType,o=s.phoneSignInInfo.recaptchaVersion;return Object.assign(s,{phoneSignInInfo:{recaptchaToken:n,captchaResponse:i,clientType:a,recaptchaVersion:o}}),s}else return Object.assign(s,{recaptchaToken:n}),s}/**
 * @license
 * Copyright 2021 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function fr(t,e){return e?Me(e):(_(t._popupRedirectResolver,t,"argument-error"),t._popupRedirectResolver)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class ls extends qr{constructor(e){super("custom","custom"),this.params=e}_getIdTokenResponse(e){return xt(e,this._buildIdpRequest())}_linkToIdToken(e,r){return xt(e,this._buildIdpRequest(r))}_getReauthenticationResolver(e){return xt(e,this._buildIdpRequest())}_buildIdpRequest(e){const r={requestUri:this.params.requestUri,sessionId:this.params.sessionId,postBody:this.params.postBody,tenantId:this.params.tenantId,pendingToken:this.params.pendingToken,returnSecureToken:!0,returnIdpCredential:!0};return e&&(r.idToken=e),r}}function nm(t){return mo(t.auth,new ls(t),t.bypassAuthState)}function sm(t){const{auth:e,user:r}=t;return _(r,e,"internal-error"),If(r,new ls(t),t.bypassAuthState)}async function im(t){const{auth:e,user:r}=t;return _(r,e,"internal-error"),fo(r,new ls(t),t.bypassAuthState)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class xo{constructor(e,r,n,s,i=!1){this.auth=e,this.resolver=n,this.user=s,this.bypassAuthState=i,this.pendingPromise=null,this.eventManager=null,this.filter=Array.isArray(r)?r:[r]}execute(){return new Promise(async(e,r)=>{this.pendingPromise={resolve:e,reject:r};try{this.eventManager=await this.resolver._initialize(this.auth),await this.onExecution(),this.eventManager.registerConsumer(this)}catch(n){this.reject(n)}})}async onAuthEvent(e){const{urlResponse:r,sessionId:n,postBody:s,tenantId:i,error:a,type:o}=e;if(a){this.reject(a);return}const c={auth:this.auth,requestUri:r,sessionId:n,tenantId:i||void 0,postBody:s||void 0,user:this.user,bypassAuthState:this.bypassAuthState};try{this.resolve(await this.getIdpTask(o)(c))}catch(l){this.reject(l)}}onError(e){this.reject(e)}getIdpTask(e){switch(e){case"signInViaPopup":case"signInViaRedirect":return nm;case"linkViaPopup":case"linkViaRedirect":return im;case"reauthViaPopup":case"reauthViaRedirect":return sm;default:ve(this.auth,"internal-error")}}resolve(e){Ve(this.pendingPromise,"Pending promise was never set"),this.pendingPromise.resolve(e),this.unregisterAndCleanUp()}reject(e){Ve(this.pendingPromise,"Pending promise was never set"),this.pendingPromise.reject(e),this.unregisterAndCleanUp()}unregisterAndCleanUp(){this.eventManager&&this.eventManager.unregisterConsumer(this),this.pendingPromise=null,this.cleanUp()}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const am=new ur(2e3,1e4);async function om(t,e,r){if(ie(t.app))return Promise.reject(be(t,"operation-not-supported-in-this-environment"));const n=ae(t);Vr(t,e,Ut);const s=fr(n,r);return new tt(n,"signInViaPopup",e,s).executeNotNull()}async function aw(t,e,r){const n=W(t);Vr(n.auth,e,Ut);const s=fr(n.auth,r);return new tt(n.auth,"linkViaPopup",e,s,n).executeNotNull()}class tt extends xo{constructor(e,r,n,s,i){super(e,r,s,i),this.provider=n,this.authWindow=null,this.pollId=null,tt.currentPopupAction&&tt.currentPopupAction.cancel(),tt.currentPopupAction=this}async executeNotNull(){const e=await this.execute();return _(e,this.auth,"internal-error"),e}async onExecution(){Ve(this.filter.length===1,"Popup operations only handle one event");const e=Xr();this.authWindow=await this.resolver._openPopup(this.auth,this.provider,this.filter[0],e),this.authWindow.associatedEvent=e,this.resolver._originValidation(this.auth).catch(r=>{this.reject(r)}),this.resolver._isIframeWebStorageSupported(this.auth,r=>{r||this.reject(be(this.auth,"web-storage-unsupported"))}),this.pollUserCancellation()}get eventId(){var e;return((e=this.authWindow)==null?void 0:e.associatedEvent)||null}cancel(){this.reject(be(this.auth,"cancelled-popup-request"))}cleanUp(){this.authWindow&&this.authWindow.close(),this.pollId&&window.clearTimeout(this.pollId),this.authWindow=null,this.pollId=null,tt.currentPopupAction=null}pollUserCancellation(){const e=()=>{var r,n;if((n=(r=this.authWindow)==null?void 0:r.window)!=null&&n.closed){this.pollId=window.setTimeout(()=>{this.pollId=null,this.reject(be(this.auth,"popup-closed-by-user"))},8e3);return}this.pollId=window.setTimeout(e,am.get())};e()}}tt.currentPopupAction=null;/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const cm="pendingRedirect",Dr=new Map;class lm extends xo{constructor(e,r,n=!1){super(e,["signInViaRedirect","linkViaRedirect","reauthViaRedirect","unknown"],r,void 0,n),this.eventId=null}async execute(){let e=Dr.get(this.auth._key());if(!e){try{const n=await dm(this.resolver,this.auth)?await super.execute():null;e=()=>Promise.resolve(n)}catch(r){e=()=>Promise.reject(r)}Dr.set(this.auth._key(),e)}return this.bypassAuthState||Dr.set(this.auth._key(),()=>Promise.resolve(null)),e()}async onAuthEvent(e){if(e.type==="signInViaRedirect")return super.onAuthEvent(e);if(e.type==="unknown"){this.resolve(null);return}if(e.eventId){const r=await this.auth._redirectUserForId(e.eventId);if(r)return this.user=r,super.onAuthEvent(e);this.resolve(null)}}async onExecution(){}cleanUp(){}}async function dm(t,e){const r=Po(e),n=Do(t);if(!await n._isAvailable())return!1;const s=await n._get(r)==="true";return await n._remove(r),s}async function Ro(t,e){return Do(t)._set(Po(e),"true")}function um(t,e){Dr.set(t._key(),e)}function Do(t){return Me(t._redirectPersistence)}function Po(t){return xr(cm,t.config.apiKey,t.name)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function hm(t,e,r){return pm(t,e,r)}async function pm(t,e,r){if(ie(t.app))return Promise.reject(me(t));const n=ae(t);Vr(t,e,Ut),await n._initializationPromise;const s=fr(n,r);return await Ro(s,n),s._openRedirect(n,e,"signInViaRedirect")}function ow(t,e,r){return fm(t,e,r)}async function fm(t,e,r){const n=W(t);Vr(n.auth,e,Ut),await n.auth._initializationPromise;const s=fr(n.auth,r);await zr(!1,n,e.providerId),await Ro(s,n.auth);const i=await gm(n);return s._openRedirect(n.auth,e,"linkViaRedirect",i)}async function mm(t,e){return await ae(t)._initializationPromise,Co(t,e,!1)}async function Co(t,e,r=!1){if(ie(t.app))return Promise.reject(me(t));const n=ae(t),s=fr(n,e),a=await new lm(n,s,r).execute();return a&&!r&&(delete a.user._redirectEventId,await n._persistUserIfCurrent(a.user),await n._setRedirectUser(null,e)),a}async function gm(t){const e=Xr(`${t.uid}:::`);return t._redirectEventId=e,await t.auth._setRedirectUser(t),await t.auth._persistUserIfCurrent(t),e}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const ym=10*60*1e3;class bm{constructor(e){this.auth=e,this.cachedEventUids=new Set,this.consumers=new Set,this.queuedRedirectEvent=null,this.hasHandledPotentialRedirect=!1,this.lastProcessedEventTime=Date.now()}registerConsumer(e){this.consumers.add(e),this.queuedRedirectEvent&&this.isEventForConsumer(this.queuedRedirectEvent,e)&&(this.sendToConsumer(this.queuedRedirectEvent,e),this.saveEventToCache(this.queuedRedirectEvent),this.queuedRedirectEvent=null)}unregisterConsumer(e){this.consumers.delete(e)}onEvent(e){if(this.hasEventBeenHandled(e))return!1;let r=!1;return this.consumers.forEach(n=>{this.isEventForConsumer(e,n)&&(r=!0,this.sendToConsumer(e,n),this.saveEventToCache(e))}),this.hasHandledPotentialRedirect||!wm(e)||(this.hasHandledPotentialRedirect=!0,r||(this.queuedRedirectEvent=e,r=!0)),r}sendToConsumer(e,r){var n;if(e.error&&!No(e)){const s=((n=e.error.code)==null?void 0:n.split("auth/")[1])||"internal-error";r.onError(be(this.auth,s))}else r.onAuthEvent(e)}isEventForConsumer(e,r){const n=r.eventId===null||!!e.eventId&&e.eventId===r.eventId;return r.filter.includes(e.type)&&n}hasEventBeenHandled(e){return Date.now()-this.lastProcessedEventTime>=ym&&this.cachedEventUids.clear(),this.cachedEventUids.has(Ti(e))}saveEventToCache(e){this.cachedEventUids.add(Ti(e)),this.lastProcessedEventTime=Date.now()}}function Ti(t){return[t.type,t.eventId,t.sessionId,t.tenantId].filter(e=>e).join("-")}function No({type:t,error:e}){return t==="unknown"&&(e==null?void 0:e.code)==="auth/no-auth-event"}function wm(t){switch(t.type){case"signInViaRedirect":case"linkViaRedirect":case"reauthViaRedirect":return!0;case"unknown":return No(t);default:return!1}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function vm(t,e={}){return ne(t,"GET","/v1/projects",e)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const _m=/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,Tm=/^https?/;async function Sm(t){if(t.config.emulator)return;const{authorizedDomains:e}=await vm(t);for(const r of e)try{if(Im(r))return}catch{}ve(t,"unauthorized-domain")}function Im(t){const e=rr(),{protocol:r,hostname:n}=new URL(e);if(t.startsWith("chrome-extension://")){const a=new URL(t);return a.hostname===""&&n===""?r==="chrome-extension:"&&t.replace("chrome-extension://","")===e.replace("chrome-extension://",""):r==="chrome-extension:"&&a.hostname===n}if(!Tm.test(r))return!1;if(_m.test(t))return n===t;const s=t.replace(/\./g,"\\.");return new RegExp("^(.+\\."+s+"|"+s+")$","i").test(n)}/**
 * @license
 * Copyright 2020 Google LLC.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Am=new ur(3e4,6e4);function Si(){const t=ee().___jsl;if(t!=null&&t.H){for(const e of Object.keys(t.H))if(t.H[e].r=t.H[e].r||[],t.H[e].L=t.H[e].L||[],t.H[e].r=[...t.H[e].L],t.CP)for(let r=0;r<t.CP.length;r++)t.CP[r]=null}}function Em(t){return new Promise((e,r)=>{var s,i,a;function n(){Si(),gapi.load("gapi.iframes",{callback:()=>{e(gapi.iframes.getContext())},ontimeout:()=>{Si(),r(be(t,"network-request-failed"))},timeout:Am.get()})}if((i=(s=ee().gapi)==null?void 0:s.iframes)!=null&&i.Iframe)e(gapi.iframes.getContext());else if((a=ee().gapi)!=null&&a.load)n();else{const o=oo("iframefcb");return ee()[o]=()=>{gapi.load?n():r(be(t,"network-request-failed"))},is(`${Wp()}?onload=${o}`).catch(c=>r(c))}}).catch(e=>{throw Pr=null,e})}let Pr=null;function km(t){return Pr=Pr||Em(t),Pr}/**
 * @license
 * Copyright 2020 Google LLC.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const xm=new ur(5e3,15e3),Rm="__/auth/iframe",Dm="emulator/auth/iframe",Pm={style:{position:"absolute",top:"-100px",width:"1px",height:"1px"},"aria-hidden":"true",tabindex:"-1"},Cm=new Map([["identitytoolkit.googleapis.com","p"],["staging-identitytoolkit.sandbox.googleapis.com","s"],["test-identitytoolkit.sandbox.googleapis.com","t"]]);function Nm(t){const e=t.config;_(e.authDomain,t,"auth-domain-config-required");const r=e.emulator?ns(e,Dm):`https://${t.config.authDomain}/${Rm}`,n={apiKey:e.apiKey,appName:t.name,v:dr},s=Cm.get(t.config.apiHost);s&&(n.eid=s);const i=t._getFrameworks();return i.length&&(n.fw=i.join(",")),`${r}?${Ot(n).slice(1)}`}async function Om(t){const e=await km(t),r=ee().gapi;return _(r,t,"internal-error"),e.open({where:document.body,url:Nm(t),messageHandlersFilter:r.iframes.CROSS_ORIGIN_IFRAMES_FILTER,attributes:Pm,dontclear:!0},n=>new Promise(async(s,i)=>{await n.restyle({setHideOnLeave:!1});const a=be(t,"network-request-failed"),o=ee().setTimeout(()=>{i(a)},xm.get());function c(){ee().clearTimeout(o),s(n)}n.ping(c).then(c,()=>{i(a)})}))}/**
 * @license
 * Copyright 2020 Google LLC.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Um={location:"yes",resizable:"yes",statusbar:"yes",toolbar:"no"},Lm=500,Mm=600,jm="_blank",Fm="http://localhost";class Ii{constructor(e){this.window=e,this.associatedEvent=null}close(){if(this.window)try{this.window.close()}catch{}}}function Bm(t,e,r,n=Lm,s=Mm){const i=Math.max((window.screen.availHeight-s)/2,0).toString(),a=Math.max((window.screen.availWidth-n)/2,0).toString();let o="";const c={...Um,width:n.toString(),height:s.toString(),top:i,left:a},l=ge().toLowerCase();r&&(o=eo(l)?jm:r),Za(l)&&(e=e||Fm,c.scrollbars="yes");const u=Object.entries(c).reduce((f,[h,w])=>`${f}${h}=${w},`,"");if(Op(l)&&o!=="_self")return Vm(e||"",o),new Ii(null);const p=window.open(e||"",o,u);_(p,t,"popup-blocked");try{p.focus()}catch{}return new Ii(p)}function Vm(t,e){const r=document.createElement("a");r.href=t,r.target=e;const n=document.createEvent("MouseEvent");n.initMouseEvent("click",!0,!0,window,1,0,0,0,0,!1,!1,!1,!1,1,null),r.dispatchEvent(n)}/**
 * @license
 * Copyright 2021 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const $m="__/auth/handler",qm="emulator/auth/handler",Wm=encodeURIComponent("fac");async function Ai(t,e,r,n,s,i){_(t.config.authDomain,t,"auth-domain-config-required"),_(t.config.apiKey,t,"invalid-api-key");const a={apiKey:t.config.apiKey,appName:t.name,authType:r,redirectUrl:n,v:dr,eventId:s};if(e instanceof Ut){e.setDefaultLanguage(t.languageCode),a.providerId=e.providerId||"",Ju(e.getCustomParameters())||(a.customParameters=JSON.stringify(e.getCustomParameters()));for(const[u,p]of Object.entries({}))a[u]=p}if(e instanceof Lt){const u=e.getScopes().filter(p=>p!=="");u.length>0&&(a.scopes=u.join(","))}t.tenantId&&(a.tid=t.tenantId);const o=a;for(const u of Object.keys(o))o[u]===void 0&&delete o[u];const c=await t._getAppCheckToken(),l=c?`#${Wm}=${encodeURIComponent(c)}`:"";return`${Hm(t)}?${Ot(o).slice(1)}${l}`}function Hm({config:t}){return t.emulator?ns(t,qm):`https://${t.authDomain}/${$m}`}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const _n="webStorageSupport";class zm{constructor(){this.eventManagers={},this.iframes={},this.originValidationPromises={},this._redirectPersistence=To,this._completeRedirectFn=Co,this._overrideRedirectResult=um}async _openPopup(e,r,n,s){var a;Ve((a=this.eventManagers[e._key()])==null?void 0:a.manager,"_initialize() not called before _openPopup()");const i=await Ai(e,r,n,rr(),s);return Bm(e,i,Xr())}async _openRedirect(e,r,n,s){await this._originValidation(e);const i=await Ai(e,r,n,rr(),s);return Vf(i),new Promise(()=>{})}_initialize(e){const r=e._key();if(this.eventManagers[r]){const{manager:s,promise:i}=this.eventManagers[r];return s?Promise.resolve(s):(Ve(i,"If manager is not set, promise should be"),i)}const n=this.initAndGetManager(e);return this.eventManagers[r]={promise:n},n.catch(()=>{delete this.eventManagers[r]}),n}async initAndGetManager(e){const r=await Om(e),n=new bm(e);return r.register("authEvent",s=>(_(s==null?void 0:s.authEvent,e,"invalid-auth-event"),{status:n.onEvent(s.authEvent)?"ACK":"ERROR"}),gapi.iframes.CROSS_ORIGIN_IFRAMES_FILTER),this.eventManagers[e._key()]={manager:n},this.iframes[e._key()]=r,n}_isIframeWebStorageSupported(e,r){this.iframes[e._key()].send(_n,{type:_n},s=>{var a;const i=(a=s==null?void 0:s[0])==null?void 0:a[_n];i!==void 0&&r(!!i),ve(e,"internal-error")},gapi.iframes.CROSS_ORIGIN_IFRAMES_FILTER)}_originValidation(e){const r=e._key();return this.originValidationPromises[r]||(this.originValidationPromises[r]=Sm(e)),this.originValidationPromises[r]}get _shouldInitProactively(){return io()||Qa()||ss()}}const Gm=zm;var Ei="@firebase/auth",ki="1.13.0";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Km{constructor(e){this.auth=e,this.internalListeners=new Map}getUid(){var e;return this.assertAuthConfigured(),((e=this.auth.currentUser)==null?void 0:e.uid)||null}async getToken(e){return this.assertAuthConfigured(),await this.auth._initializationPromise,this.auth.currentUser?{accessToken:await this.auth.currentUser.getIdToken(e)}:null}addAuthTokenListener(e){if(this.assertAuthConfigured(),this.internalListeners.has(e))return;const r=this.auth.onIdTokenChanged(n=>{e((n==null?void 0:n.stsTokenManager.accessToken)||null)});this.internalListeners.set(e,r),this.updateProactiveRefresh()}removeAuthTokenListener(e){this.assertAuthConfigured();const r=this.internalListeners.get(e);r&&(this.internalListeners.delete(e),r(),this.updateProactiveRefresh())}assertAuthConfigured(){_(this.auth._initializationPromise,"dependent-sdk-initialized-before-auth")}updateProactiveRefresh(){this.internalListeners.size>0?this.auth._startProactiveRefresh():this.auth._stopProactiveRefresh()}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Xm(t){switch(t){case"Node":return"node";case"ReactNative":return"rn";case"Worker":return"webworker";case"Cordova":return"cordova";case"WebExtension":return"web-extension";default:return}}function Ym(t){Be(new Pe("auth",(e,{options:r})=>{const n=e.getProvider("app").getImmediate(),s=e.getProvider("heartbeat"),i=e.getProvider("app-check-internal"),{apiKey:a,authDomain:o}=n.options;_(a&&!a.includes(":"),"invalid-api-key",{appName:n.name});const c={apiKey:a,authDomain:o,clientPlatform:t,apiHost:"identitytoolkit.googleapis.com",tokenApiHost:"securetoken.googleapis.com",apiScheme:"https",sdkClientVersion:ao(t)},l=new Bp(n,s,i,c);return tf(l,r),l},"PUBLIC").setInstantiationMode("EXPLICIT").setInstanceCreatedCallback((e,r,n)=>{e.getProvider("auth-internal").initialize()})),Be(new Pe("auth-internal",e=>{const r=ae(e.getProvider("auth").getImmediate());return(n=>new Km(n))(r)},"PRIVATE").setInstantiationMode("EXPLICIT")),De(Ei,ki,Xm(t)),De(Ei,ki,"esm2020")}/**
 * @license
 * Copyright 2021 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Jm=5*60,Zm=Na("authIdTokenMaxAge")||Jm;let xi=null;const Qm=t=>async e=>{const r=e&&await e.getIdTokenResult(),n=r&&(new Date().getTime()-Date.parse(r.issuedAtTime))/1e3;if(n&&n>Zm)return;const s=r==null?void 0:r.token;xi!==s&&(xi=s,await fetch(t,{method:s?"POST":"DELETE",headers:s?{Authorization:`Bearer ${s}`}:{}}))};function eg(t=Ba()){const e=lr(t,"auth");if(e.isInitialized())return e.getImmediate();const r=ef(t,{popupRedirectResolver:Gm,persistence:[Yf,vo,To]}),n=Na("authTokenSyncURL");if(n&&typeof isSecureContext=="boolean"&&isSecureContext){const i=new URL(n,location.origin);if(location.origin===i.origin){const a=Qm(i.toString());Lf(r,a,()=>a(r.currentUser)),Uf(r,o=>a(o))}}const s=Bu("auth");return s&&rf(r,`http://${s}`),r}function tg(){var t;return((t=document.getElementsByTagName("head"))==null?void 0:t[0])??document}Vp({loadJS(t){return new Promise((e,r)=>{const n=document.createElement("script");n.setAttribute("src",t),n.onload=e,n.onerror=s=>{const i=be("internal-error");i.customData=s,r(i)},n.type="text/javascript",n.charset="UTF-8",tg().appendChild(n)})},gapiScript:"https://apis.google.com/js/api.js",recaptchaV2Script:"https://www.google.com/recaptcha/api.js",recaptchaEnterpriseScript:"https://www.google.com/recaptcha/enterprise.js?render="});Ym("Browser");const Oo="@firebase/installations",ds="0.6.21";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Uo=1e4,Lo=`w:${ds}`,Mo="FIS_v2",rg="https://firebaseinstallations.googleapis.com/v1",ng=60*60*1e3,sg="installations",ig="Installations";/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const ag={"missing-app-config-values":'Missing App configuration value: "{$valueName}"',"not-registered":"Firebase Installation is not registered.","installation-not-found":"Firebase Installation not found.","request-failed":'{$requestName} request failed with error "{$serverCode} {$serverStatus}: {$serverMessage}"',"app-offline":"Could not process request. Application offline.","delete-pending-registration":"Can't delete installation while there is a pending registration request."},ft=new bt(sg,ig,ag);function jo(t){return t instanceof We&&t.code.includes("request-failed")}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Fo({projectId:t}){return`${rg}/projects/${t}/installations`}function Bo(t){return{token:t.token,requestStatus:2,expiresIn:cg(t.expiresIn),creationTime:Date.now()}}async function Vo(t,e){const n=(await e.json()).error;return ft.create("request-failed",{requestName:t,serverCode:n.code,serverMessage:n.message,serverStatus:n.status})}function $o({apiKey:t}){return new Headers({"Content-Type":"application/json",Accept:"application/json","x-goog-api-key":t})}function og(t,{refreshToken:e}){const r=$o(t);return r.append("Authorization",lg(e)),r}async function qo(t){const e=await t();return e.status>=500&&e.status<600?t():e}function cg(t){return Number(t.replace("s","000"))}function lg(t){return`${Mo} ${t}`}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function dg({appConfig:t,heartbeatServiceProvider:e},{fid:r}){const n=Fo(t),s=$o(t),i=e.getImmediate({optional:!0});if(i){const l=await i.getHeartbeatsHeader();l&&s.append("x-firebase-client",l)}const a={fid:r,authVersion:Mo,appId:t.appId,sdkVersion:Lo},o={method:"POST",headers:s,body:JSON.stringify(a)},c=await qo(()=>fetch(n,o));if(c.ok){const l=await c.json();return{fid:l.fid||r,registrationStatus:2,refreshToken:l.refreshToken,authToken:Bo(l.authToken)}}else throw await Vo("Create Installation",c)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Wo(t){return new Promise(e=>{setTimeout(e,t)})}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ug(t){return btoa(String.fromCharCode(...t)).replace(/\+/g,"-").replace(/\//g,"_")}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const hg=/^[cdef][\w-]{21}$/,Vn="";function pg(){try{const t=new Uint8Array(17);(self.crypto||self.msCrypto).getRandomValues(t),t[0]=112+t[0]%16;const r=fg(t);return hg.test(r)?r:Vn}catch{return Vn}}function fg(t){return ug(t).substr(0,22)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Jr(t){return`${t.appName}!${t.appId}`}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Ho=new Map;function zo(t,e){const r=Jr(t);Go(r,e),mg(r,e)}function Go(t,e){const r=Ho.get(t);if(r)for(const n of r)n(e)}function mg(t,e){const r=gg();r&&r.postMessage({key:t,fid:e}),yg()}let ut=null;function gg(){return!ut&&"BroadcastChannel"in self&&(ut=new BroadcastChannel("[Firebase] FID Change"),ut.onmessage=t=>{Go(t.data.key,t.data.fid)}),ut}function yg(){Ho.size===0&&ut&&(ut.close(),ut=null)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const bg="firebase-installations-database",wg=1,mt="firebase-installations-store";let Tn=null;function us(){return Tn||(Tn=Br(bg,wg,{upgrade:(t,e)=>{switch(e){case 0:t.createObjectStore(mt)}}})),Tn}async function jr(t,e){const r=Jr(t),s=(await us()).transaction(mt,"readwrite"),i=s.objectStore(mt),a=await i.get(r);return await i.put(e,r),await s.done,(!a||a.fid!==e.fid)&&zo(t,e.fid),e}async function Ko(t){const e=Jr(t),n=(await us()).transaction(mt,"readwrite");await n.objectStore(mt).delete(e),await n.done}async function Zr(t,e){const r=Jr(t),s=(await us()).transaction(mt,"readwrite"),i=s.objectStore(mt),a=await i.get(r),o=e(a);return o===void 0?await i.delete(r):await i.put(o,r),await s.done,o&&(!a||a.fid!==o.fid)&&zo(t,o.fid),o}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function hs(t){let e;const r=await Zr(t.appConfig,n=>{const s=vg(n),i=_g(t,s);return e=i.registrationPromise,i.installationEntry});return r.fid===Vn?{installationEntry:await e}:{installationEntry:r,registrationPromise:e}}function vg(t){const e=t||{fid:pg(),registrationStatus:0};return Xo(e)}function _g(t,e){if(e.registrationStatus===0){if(!navigator.onLine){const s=Promise.reject(ft.create("app-offline"));return{installationEntry:e,registrationPromise:s}}const r={fid:e.fid,registrationStatus:1,registrationTime:Date.now()},n=Tg(t,r);return{installationEntry:r,registrationPromise:n}}else return e.registrationStatus===1?{installationEntry:e,registrationPromise:Sg(t)}:{installationEntry:e}}async function Tg(t,e){try{const r=await dg(t,e);return jr(t.appConfig,r)}catch(r){throw jo(r)&&r.customData.serverCode===409?await Ko(t.appConfig):await jr(t.appConfig,{fid:e.fid,registrationStatus:0}),r}}async function Sg(t){let e=await Ri(t.appConfig);for(;e.registrationStatus===1;)await Wo(100),e=await Ri(t.appConfig);if(e.registrationStatus===0){const{installationEntry:r,registrationPromise:n}=await hs(t);return n||r}return e}function Ri(t){return Zr(t,e=>{if(!e)throw ft.create("installation-not-found");return Xo(e)})}function Xo(t){return Ig(t)?{fid:t.fid,registrationStatus:0}:t}function Ig(t){return t.registrationStatus===1&&t.registrationTime+Uo<Date.now()}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Ag({appConfig:t,heartbeatServiceProvider:e},r){const n=Eg(t,r),s=og(t,r),i=e.getImmediate({optional:!0});if(i){const l=await i.getHeartbeatsHeader();l&&s.append("x-firebase-client",l)}const a={installation:{sdkVersion:Lo,appId:t.appId}},o={method:"POST",headers:s,body:JSON.stringify(a)},c=await qo(()=>fetch(n,o));if(c.ok){const l=await c.json();return Bo(l)}else throw await Vo("Generate Auth Token",c)}function Eg(t,{fid:e}){return`${Fo(t)}/${e}/authTokens:generate`}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function ps(t,e=!1){let r;const n=await Zr(t.appConfig,i=>{if(!Yo(i))throw ft.create("not-registered");const a=i.authToken;if(!e&&Rg(a))return i;if(a.requestStatus===1)return r=kg(t,e),i;{if(!navigator.onLine)throw ft.create("app-offline");const o=Pg(i);return r=xg(t,o),o}});return r?await r:n.authToken}async function kg(t,e){let r=await Di(t.appConfig);for(;r.authToken.requestStatus===1;)await Wo(100),r=await Di(t.appConfig);const n=r.authToken;return n.requestStatus===0?ps(t,e):n}function Di(t){return Zr(t,e=>{if(!Yo(e))throw ft.create("not-registered");const r=e.authToken;return Cg(r)?{...e,authToken:{requestStatus:0}}:e})}async function xg(t,e){try{const r=await Ag(t,e),n={...e,authToken:r};return await jr(t.appConfig,n),r}catch(r){if(jo(r)&&(r.customData.serverCode===401||r.customData.serverCode===404))await Ko(t.appConfig);else{const n={...e,authToken:{requestStatus:0}};await jr(t.appConfig,n)}throw r}}function Yo(t){return t!==void 0&&t.registrationStatus===2}function Rg(t){return t.requestStatus===2&&!Dg(t)}function Dg(t){const e=Date.now();return e<t.creationTime||t.creationTime+t.expiresIn<e+ng}function Pg(t){const e={requestStatus:1,requestTime:Date.now()};return{...t,authToken:e}}function Cg(t){return t.requestStatus===1&&t.requestTime+Uo<Date.now()}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Ng(t){const e=t,{installationEntry:r,registrationPromise:n}=await hs(e);return n?n.catch(console.error):ps(e).catch(console.error),r.fid}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function Og(t,e=!1){const r=t;return await Ug(r),(await ps(r,e)).token}async function Ug(t){const{registrationPromise:e}=await hs(t);e&&await e}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Lg(t){if(!t||!t.options)throw Sn("App Configuration");if(!t.name)throw Sn("App Name");const e=["projectId","apiKey","appId"];for(const r of e)if(!t.options[r])throw Sn(r);return{appName:t.name,projectId:t.options.projectId,apiKey:t.options.apiKey,appId:t.options.appId}}function Sn(t){return ft.create("missing-app-config-values",{valueName:t})}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Jo="installations",Mg="installations-internal",jg=t=>{const e=t.getProvider("app").getImmediate(),r=Lg(e),n=lr(e,"heartbeat");return{app:e,appConfig:r,heartbeatServiceProvider:n,_delete:()=>Promise.resolve()}},Fg=t=>{const e=t.getProvider("app").getImmediate(),r=lr(e,Jo).getImmediate();return{getId:()=>Ng(r),getToken:s=>Og(r,s)}};function Bg(){Be(new Pe(Jo,jg,"PUBLIC")),Be(new Pe(Mg,Fg,"PRIVATE"))}Bg();De(Oo,ds);De(Oo,ds,"esm2020");/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Vg="/firebase-messaging-sw.js",$g="/firebase-cloud-messaging-push-scope",Zo="BDOU99-h67HcA6JeFXHbSNMu7e2yNNu3RzoMj8TM4W88jITfq7ZmPvIM1Iv-4_l2LxQcYwhqby2xGpWwzjfAnG4",qg="https://fcmregistrations.googleapis.com/v1",Qo="google.c.a.c_id",Wg="google.c.a.c_l",Hg="google.c.a.ts",zg="google.c.a.e",Pi=1e4;var Ci;(function(t){t[t.DATA_MESSAGE=1]="DATA_MESSAGE",t[t.DISPLAY_NOTIFICATION=3]="DISPLAY_NOTIFICATION"})(Ci||(Ci={}));/**
 * @license
 * Copyright 2018 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except
 * in compliance with the License. You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under the License
 * is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express
 * or implied. See the License for the specific language governing permissions and limitations under
 * the License.
 */var ir;(function(t){t.PUSH_RECEIVED="push-received",t.NOTIFICATION_CLICKED="notification-clicked"})(ir||(ir={}));/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ue(t){const e=new Uint8Array(t);return btoa(String.fromCharCode(...e)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_")}function Gg(t){const e="=".repeat((4-t.length%4)%4),r=(t+e).replace(/\-/g,"+").replace(/_/g,"/"),n=atob(r),s=new Uint8Array(n.length);for(let i=0;i<n.length;++i)s[i]=n.charCodeAt(i);return s}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const In="fcm_token_details_db",Kg=5,Ni="fcm_token_object_Store";async function Xg(t){if("databases"in indexedDB&&!(await indexedDB.databases()).map(i=>i.name).includes(In))return null;let e=null;return(await Br(In,Kg,{upgrade:async(n,s,i,a)=>{if(s<2||!n.objectStoreNames.contains(Ni))return;const o=a.objectStore(Ni),c=await o.index("fcmSenderId").get(t);if(await o.clear(),!!c){if(s===2){const l=c;if(!l.auth||!l.p256dh||!l.endpoint)return;e={token:l.fcmToken,createTime:l.createTime??Date.now(),subscriptionOptions:{auth:l.auth,p256dh:l.p256dh,endpoint:l.endpoint,swScope:l.swScope,vapidKey:typeof l.vapidKey=="string"?l.vapidKey:Ue(l.vapidKey)}}}else if(s===3){const l=c;e={token:l.fcmToken,createTime:l.createTime,subscriptionOptions:{auth:Ue(l.auth),p256dh:Ue(l.p256dh),endpoint:l.endpoint,swScope:l.swScope,vapidKey:Ue(l.vapidKey)}}}else if(s===4){const l=c;e={token:l.fcmToken,createTime:l.createTime,subscriptionOptions:{auth:Ue(l.auth),p256dh:Ue(l.p256dh),endpoint:l.endpoint,swScope:l.swScope,vapidKey:Ue(l.vapidKey)}}}}}})).close(),await mn(In),await mn("fcm_vapid_details_db"),await mn("undefined"),Yg(e)?e:null}function Yg(t){if(!t||!t.subscriptionOptions)return!1;const{subscriptionOptions:e}=t;return typeof t.createTime=="number"&&t.createTime>0&&typeof t.token=="string"&&t.token.length>0&&typeof e.auth=="string"&&e.auth.length>0&&typeof e.p256dh=="string"&&e.p256dh.length>0&&typeof e.endpoint=="string"&&e.endpoint.length>0&&typeof e.swScope=="string"&&e.swScope.length>0&&typeof e.vapidKey=="string"&&e.vapidKey.length>0}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Jg="firebase-messaging-database",Zg=1,ar="firebase-messaging-store";let An=null;function ec(){return An||(An=Br(Jg,Zg,{upgrade:(t,e)=>{switch(e){case 0:t.createObjectStore(ar)}}})),An}async function Qg(t){const e=tc(t),n=await(await ec()).transaction(ar).objectStore(ar).get(e);if(n)return n;{const s=await Xg(t.appConfig.senderId);if(s)return await fs(t,s),s}}async function fs(t,e){const r=tc(t),s=(await ec()).transaction(ar,"readwrite");return await s.objectStore(ar).put(e,r),await s.done,e}function tc({appConfig:t}){return t.appId}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const ey={"missing-app-config-values":'Missing App configuration value: "{$valueName}"',"only-available-in-window":"This method is available in a Window context.","only-available-in-sw":"This method is available in a service worker context.","permission-default":"The notification permission was not granted and dismissed instead.","permission-blocked":"The notification permission was not granted and blocked instead.","unsupported-browser":"This browser doesn't support the API's required to use the Firebase SDK.","indexed-db-unsupported":"This browser doesn't support indexedDb.open() (ex. Safari iFrame, Firefox Private Browsing, etc)","failed-service-worker-registration":"We are unable to register the default service worker. {$browserErrorMessage}","token-subscribe-failed":"A problem occurred while subscribing the user to FCM: {$errorInfo}","token-subscribe-no-token":"FCM returned no token when subscribing the user to push.","token-unsubscribe-failed":"A problem occurred while unsubscribing the user from FCM: {$errorInfo}","token-update-failed":"A problem occurred while updating the user from FCM: {$errorInfo}","token-update-no-token":"FCM returned no token when updating the user to push.","use-sw-after-get-token":"The useServiceWorker() method may only be called once and must be called before calling getToken() to ensure your service worker is used.","invalid-sw-registration":"The input to useServiceWorker() must be a ServiceWorkerRegistration.","invalid-bg-handler":"The input to setBackgroundMessageHandler() must be a function.","invalid-vapid-key":"The public VAPID key must be a string.","use-vapid-key-after-get-token":"The usePublicVapidKey() method may only be called once and must be called before calling getToken() to ensure your VAPID key is used."},he=new bt("messaging","Messaging",ey);/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function ty(t,e){const r=await gs(t),n=rc(e),s={method:"POST",headers:r,body:JSON.stringify(n)};let i;try{i=await(await fetch(ms(t.appConfig),s)).json()}catch(a){throw he.create("token-subscribe-failed",{errorInfo:a==null?void 0:a.toString()})}if(i.error){const a=i.error.message;throw he.create("token-subscribe-failed",{errorInfo:a})}if(!i.token)throw he.create("token-subscribe-no-token");return i.token}async function ry(t,e){const r=await gs(t),n=rc(e.subscriptionOptions),s={method:"PATCH",headers:r,body:JSON.stringify(n)};let i;try{i=await(await fetch(`${ms(t.appConfig)}/${e.token}`,s)).json()}catch(a){throw he.create("token-update-failed",{errorInfo:a==null?void 0:a.toString()})}if(i.error){const a=i.error.message;throw he.create("token-update-failed",{errorInfo:a})}if(!i.token)throw he.create("token-update-no-token");return i.token}async function ny(t,e){const n={method:"DELETE",headers:await gs(t)};try{const i=await(await fetch(`${ms(t.appConfig)}/${e}`,n)).json();if(i.error){const a=i.error.message;throw he.create("token-unsubscribe-failed",{errorInfo:a})}}catch(s){throw he.create("token-unsubscribe-failed",{errorInfo:s==null?void 0:s.toString()})}}function ms({projectId:t}){return`${qg}/projects/${t}/registrations`}async function gs({appConfig:t,installations:e}){const r=await e.getToken();return new Headers({"Content-Type":"application/json",Accept:"application/json","x-goog-api-key":t.apiKey,"x-goog-firebase-installations-auth":`FIS ${r}`})}function rc({p256dh:t,auth:e,endpoint:r,vapidKey:n}){const s={web:{endpoint:r,auth:e,p256dh:t}};return n!==Zo&&(s.web.applicationPubKey=n),s}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const sy=7*24*60*60*1e3;async function iy(t){const e=await oy(t.swRegistration,t.vapidKey),r={vapidKey:t.vapidKey,swScope:t.swRegistration.scope,endpoint:e.endpoint,auth:Ue(e.getKey("auth")),p256dh:Ue(e.getKey("p256dh"))},n=await Qg(t.firebaseDependencies);if(n){if(cy(n.subscriptionOptions,r))return Date.now()>=n.createTime+sy?ay(t,{token:n.token,createTime:Date.now(),subscriptionOptions:r}):n.token;try{await ny(t.firebaseDependencies,n.token)}catch(s){console.warn(s)}return Oi(t.firebaseDependencies,r)}else return Oi(t.firebaseDependencies,r)}async function ay(t,e){try{const r=await ry(t.firebaseDependencies,e),n={...e,token:r,createTime:Date.now()};return await fs(t.firebaseDependencies,n),r}catch(r){throw r}}async function Oi(t,e){const n={token:await ty(t,e),createTime:Date.now(),subscriptionOptions:e};return await fs(t,n),n.token}async function oy(t,e){const r=await t.pushManager.getSubscription();return r||t.pushManager.subscribe({userVisibleOnly:!0,applicationServerKey:Gg(e)})}function cy(t,e){const r=e.vapidKey===t.vapidKey,n=e.endpoint===t.endpoint,s=e.auth===t.auth,i=e.p256dh===t.p256dh;return r&&n&&s&&i}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ui(t){const e={from:t.from,collapseKey:t.collapse_key,messageId:t.fcmMessageId};return ly(e,t),dy(e,t),uy(e,t),e}function ly(t,e){if(!e.notification)return;t.notification={};const r=e.notification.title;r&&(t.notification.title=r);const n=e.notification.body;n&&(t.notification.body=n);const s=e.notification.image;s&&(t.notification.image=s);const i=e.notification.icon;i&&(t.notification.icon=i)}function dy(t,e){e.data&&(t.data=e.data)}function uy(t,e){var s,i,a,o;if(!e.fcmOptions&&!((s=e.notification)!=null&&s.click_action))return;t.fcmOptions={};const r=((i=e.fcmOptions)==null?void 0:i.link)??((a=e.notification)==null?void 0:a.click_action);r&&(t.fcmOptions.link=r);const n=(o=e.fcmOptions)==null?void 0:o.analytics_label;n&&(t.fcmOptions.analyticsLabel=n)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function hy(t){return typeof t=="object"&&!!t&&Qo in t}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function py(t){if(!t||!t.options)throw En("App Configuration Object");if(!t.name)throw En("App Name");const e=["projectId","apiKey","appId","messagingSenderId"],{options:r}=t;for(const n of e)if(!r[n])throw En(n);return{appName:t.name,projectId:r.projectId,apiKey:r.apiKey,appId:r.appId,senderId:r.messagingSenderId}}function En(t){return he.create("missing-app-config-values",{valueName:t})}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class fy{constructor(e,r,n){this.deliveryMetricsExportedToBigQueryEnabled=!1,this.onBackgroundMessageHandler=null,this.onMessageHandler=null,this.logEvents=[],this.isLogServiceStarted=!1;const s=py(e);this.firebaseDependencies={app:e,appConfig:s,installations:r,analyticsProvider:n}}_delete(){return Promise.resolve()}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function my(t){try{t.swRegistration=await navigator.serviceWorker.register(Vg,{scope:$g}),t.swRegistration.update().catch(()=>{}),await gy(t.swRegistration)}catch(e){throw he.create("failed-service-worker-registration",{browserErrorMessage:e==null?void 0:e.message})}}async function gy(t){return new Promise((e,r)=>{const n=setTimeout(()=>r(new Error(`Service worker not registered after ${Pi} ms`)),Pi),s=t.installing||t.waiting;t.active?(clearTimeout(n),e()):s?s.onstatechange=i=>{var a;((a=i.target)==null?void 0:a.state)==="activated"&&(s.onstatechange=null,clearTimeout(n),e())}:(clearTimeout(n),r(new Error("No incoming service worker found.")))})}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function yy(t,e){if(!e&&!t.swRegistration&&await my(t),!(!e&&t.swRegistration)){if(!(e instanceof ServiceWorkerRegistration))throw he.create("invalid-sw-registration");t.swRegistration=e}}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function by(t,e){e?t.vapidKey=e:t.vapidKey||(t.vapidKey=Zo)}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function nc(t,e){if(!navigator)throw he.create("only-available-in-window");if(Notification.permission==="default"&&await Notification.requestPermission(),Notification.permission!=="granted")throw he.create("permission-blocked");return await by(t,e==null?void 0:e.vapidKey),await yy(t,e==null?void 0:e.serviceWorkerRegistration),iy(t)}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function wy(t,e,r){const n=vy(e);(await t.firebaseDependencies.analyticsProvider.get()).logEvent(n,{message_id:r[Qo],message_name:r[Wg],message_time:r[Hg],message_device_time:Math.floor(Date.now()/1e3)})}function vy(t){switch(t){case ir.NOTIFICATION_CLICKED:return"notification_open";case ir.PUSH_RECEIVED:return"notification_foreground";default:throw new Error}}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function _y(t,e){const r=e.data;if(!r.isFirebaseMessaging)return;t.onMessageHandler&&r.messageType===ir.PUSH_RECEIVED&&(typeof t.onMessageHandler=="function"?t.onMessageHandler(Ui(r)):t.onMessageHandler.next(Ui(r)));const n=r.data;hy(n)&&n[zg]==="1"&&await wy(t,r.messageType,n)}const Li="@firebase/messaging",Mi="0.12.25";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Ty=t=>{const e=new fy(t.getProvider("app").getImmediate(),t.getProvider("installations-internal").getImmediate(),t.getProvider("analytics-internal"));return navigator.serviceWorker.addEventListener("message",r=>_y(e,r)),e},Sy=t=>{const e=t.getProvider("messaging").getImmediate();return{getToken:n=>nc(e,n)}};function Iy(){Be(new Pe("messaging",Ty,"PUBLIC")),Be(new Pe("messaging-internal",Sy,"PRIVATE")),De(Li,Mi),De(Li,Mi,"esm2020")}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */async function sc(){try{await Ua()}catch{return!1}return typeof window<"u"&&Oa()&&Gu()&&"serviceWorker"in navigator&&"PushManager"in window&&"Notification"in window&&"fetch"in window&&ServiceWorkerRegistration.prototype.hasOwnProperty("showNotification")&&PushSubscription.prototype.hasOwnProperty("getKey")}/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ay(t,e){if(!navigator)throw he.create("only-available-in-window");return t.onMessageHandler=e,()=>{t.onMessageHandler=null}}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ey(t=Ba()){return sc().then(e=>{if(!e)throw he.create("unsupported-browser")},e=>{throw he.create("indexed-db-unsupported")}),lr(W(t),"messaging").getImmediate()}async function ky(t,e){return t=W(t),nc(t,e)}function xy(t,e){return t=W(t),Ay(t,e)}Iy();const Ry={apiKey:"AIzaSyB8kD5Ma3F3LCinei3dI6f4o1ZQig_96NY",authDomain:"algo-insight-1049f.firebaseapp.com",projectId:"algo-insight-1049f",storageBucket:"algo-insight-1049f.firebasestorage.app",messagingSenderId:"824601819203",appId:"1:824601819203:web:74f4b854b328f2b413fcf6",measurementId:"G-TZ97HFXSF6"},Dy="BArYTBelObr45ItOAKlooVyOjmHRKoBiR0nDgWJHpMlsDNEbtU6Xy54zUjfOIX2iTTLx1BxCVF_zfKqb9CTTf9A";let Sr=null;function ys(){return ni().length?ni()[0]:Fa(Ry)}function ic(){return eg(ys())}async function ac(t){const{error:e}=await E.auth.signInWithIdToken({provider:"google",token:t});if(e)throw e}async function Py(){const t=ic(),e=new Ee;e.setCustomParameters({prompt:"select_account"});try{await Of(t,vo);const r=await om(t,e),n=Ee.credentialFromResult(r),s=n==null?void 0:n.idToken;if(!s)throw new Error("No Google ID token returned");return await ac(s),{}}catch(r){const n=(r==null?void 0:r.code)||"";return["auth/popup-blocked","auth/popup-closed-by-user","auth/cancelled-popup-request"].includes(n)?(await hm(t,e),{redirected:!0}):{error:r instanceof Error?r:new Error(String(r))}}}async function Cy(){try{const t=ic(),e=await mm(t);if(!(e!=null&&e.user))return{completed:!1};const r=Ee.credentialFromResult(e),n=r==null?void 0:r.idToken;if(!n)throw new Error("No Google ID token from redirect");return await ac(n),{completed:!0}}catch(t){return{completed:!1,error:t instanceof Error?t:new Error(String(t))}}}async function oc(){if(Sr)return Sr;try{return await sc()?(Sr=Ey(ys()),Sr):null}catch{return null}}async function cw(){try{const t=await oc();if(!t)return null;const e=await navigator.serviceWorker.register("/firebase-messaging-sw.js");return await ky(t,{vapidKey:Dy,serviceWorkerRegistration:e})||null}catch(t){return console.warn("[fcm] web token failed",t),null}}async function lw(t){const e=await oc();return e?xy(e,t):()=>{}}function Ny(){const[t,e]=b.useState(!0),[r,n]=b.useState(!1),[s,i]=b.useState(""),[a,o]=b.useState(""),[c,l]=b.useState(""),[u,p]=b.useState(!1),[f,h]=b.useState(!1);b.useEffect(()=>{if(Cr())return;let g=!0;return(async()=>{try{h(!0);const x=await Cy();if(!g)return;if(x.error)throw x.error;x.completed&&Ae.success("Signed in with Google!")}catch(x){g&&Ae.error(x.message||"Google sign-in failed")}finally{g&&h(!1)}})(),()=>{g=!1}},[]);const w=async()=>{h(!0);try{if(Cr()){const{error:g}=await Ru();if(g)throw g;Ae.success("Signed in with Google!")}else{const g=await Py();if(g.error)throw g.error;g.redirected||Ae.success("Signed in with Google!")}}catch(g){Ae.error(g.message||"Google sign-in failed")}finally{h(!1)}},y=async g=>{g.preventDefault(),p(!0);try{const{error:T}=await E.auth.resetPasswordForEmail(s,{redirectTo:`${window.location.origin}/reset-password`});if(T)throw T;Ae.success("Password reset link sent! Check your email.")}catch(T){Ae.error(T.message)}finally{p(!1)}},m=async g=>{g.preventDefault(),p(!0);try{if(t){const{error:T}=await E.auth.signInWithPassword({email:s,password:a});if(T)throw T;Ae.success("Welcome back!")}else{const{error:T}=await E.auth.signUp({email:s,password:a,options:{data:{full_name:c},emailRedirectTo:window.location.origin}});if(T)throw T;Ae.success("Account created successfully!")}}catch(T){Ae.error(T.message)}finally{p(!1)}};return d.jsx("div",{className:"min-h-screen bg-background flex items-center justify-center p-4",children:d.jsxs("div",{className:"w-full max-w-md",children:[d.jsxs("div",{className:"flex items-center justify-center gap-2 mb-8",children:[d.jsx("div",{className:"p-2 rounded-lg bg-primary/20",children:d.jsx(Hn,{className:"w-7 h-7 text-primary"})}),d.jsx("span",{className:"text-2xl font-bold text-foreground tracking-tight",children:"AlgoInsight"})]}),d.jsxs("div",{className:"bg-card border border-border rounded-xl p-8",children:[d.jsx("h2",{className:"text-xl font-bold text-foreground text-center mb-1",children:r?"Forgot Password":t?"Welcome Back":"Create Account"}),d.jsx("p",{className:"text-sm text-muted-foreground text-center mb-6",children:r?"Enter your email to receive a reset link":t?"Sign in to access your portfolio":"Start paper trading with ₹10,00,000"}),r?d.jsxs("form",{onSubmit:y,className:"space-y-4",children:[d.jsxs("div",{className:"relative",children:[d.jsx(Ls,{className:"absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"}),d.jsx("input",{type:"email",placeholder:"Email",value:s,onChange:g=>i(g.target.value),className:"w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50",required:!0})]}),d.jsx("button",{type:"submit",disabled:u,className:"w-full py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2 text-sm",children:u?"Sending...":d.jsxs(d.Fragment,{children:["Send Reset Link ",d.jsx(Us,{className:"w-4 h-4"})]})})]}):d.jsxs(d.Fragment,{children:[d.jsxs("button",{onClick:w,disabled:f,className:"w-full py-2.5 bg-secondary border border-border font-medium rounded-lg hover:bg-accent transition-colors disabled:opacity-50 flex items-center justify-center gap-3 text-sm text-foreground mb-4",children:[d.jsxs("svg",{className:"w-4 h-4",viewBox:"0 0 24 24",children:[d.jsx("path",{fill:"#4285F4",d:"M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"}),d.jsx("path",{fill:"#34A853",d:"M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"}),d.jsx("path",{fill:"#FBBC05",d:"M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"}),d.jsx("path",{fill:"#EA4335",d:"M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"})]}),f?"Signing in...":"Continue with Google"]}),d.jsxs("div",{className:"relative mb-4",children:[d.jsx("div",{className:"absolute inset-0 flex items-center",children:d.jsx("div",{className:"w-full border-t border-border"})}),d.jsx("div",{className:"relative flex justify-center text-xs",children:d.jsx("span",{className:"px-2 bg-card text-muted-foreground",children:"or"})})]}),d.jsxs("form",{onSubmit:m,className:"space-y-4",children:[!t&&d.jsxs("div",{className:"relative",children:[d.jsx(Hl,{className:"absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"}),d.jsx("input",{type:"text",placeholder:"Full Name",value:c,onChange:g=>l(g.target.value),className:"w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50",required:!0})]}),d.jsxs("div",{className:"relative",children:[d.jsx(Ls,{className:"absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"}),d.jsx("input",{type:"email",placeholder:"Email",value:s,onChange:g=>i(g.target.value),className:"w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50",required:!0})]}),d.jsxs("div",{className:"relative",children:[d.jsx(Fl,{className:"absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"}),d.jsx("input",{type:"password",placeholder:"Password",value:a,onChange:g=>o(g.target.value),className:"w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50",required:!0,minLength:6})]}),t&&d.jsx("div",{className:"text-right",children:d.jsx("button",{type:"button",onClick:()=>n(!0),className:"text-xs text-muted-foreground hover:text-primary transition-colors",children:"Forgot password?"})}),d.jsx("button",{type:"submit",disabled:u,className:"w-full py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2 text-sm",children:u?"Please wait...":d.jsxs(d.Fragment,{children:[t?"Sign In":"Create Account",d.jsx(Us,{className:"w-4 h-4"})]})})]})]}),d.jsx("div",{className:"mt-6 text-center",children:d.jsx("button",{onClick:()=>{r?n(!1):e(!t)},className:"text-sm text-muted-foreground hover:text-primary transition-colors",children:r?"Back to Sign In":t?"Don't have an account? Sign up":"Already have an account? Sign in"})})]}),d.jsx("p",{className:"text-[11px] text-muted-foreground text-center mt-4",children:"Paper trading platform · No real money involved · v2.0"})]})})}function $n(){return d.jsxs("div",{className:"min-h-screen bg-background flex flex-col",children:[d.jsxs("div",{className:"flex items-center justify-between px-3 py-2.5 bg-card border-b border-border pt-[max(0.5rem,env(safe-area-inset-top))]",children:[d.jsxs("div",{className:"flex items-center gap-2",children:[d.jsx("div",{className:"p-1.5 rounded-md bg-primary/20",children:d.jsx(Hn,{className:"w-5 h-5 text-primary"})}),d.jsx("span",{className:"text-lg font-bold text-foreground tracking-tight",children:"AlgoInsight"})]}),d.jsxs("div",{className:"flex items-center gap-2",children:[d.jsx("div",{className:"w-16 h-7 rounded-md bg-muted animate-pulse"}),d.jsx("div",{className:"w-9 h-9 rounded-full bg-muted animate-pulse"})]})]}),d.jsxs("div",{className:"flex-1 p-3 space-y-3",children:[d.jsx("div",{className:"h-16 rounded-xl bg-muted/50 animate-pulse"}),d.jsx("div",{className:"h-8 w-32 rounded-lg bg-muted/40 animate-pulse"}),d.jsx("div",{className:"h-48 rounded-xl bg-muted/30 animate-pulse"}),d.jsx("div",{className:"h-24 rounded-xl bg-muted/30 animate-pulse"})]})]})}function pe({children:t}){const{user:e,loading:r}=yt();return r?d.jsx($n,{}):e?d.jsx(d.Fragment,{children:t}):d.jsx(Ny,{})}function Oy(){const[t,e]=b.useState(()=>{if(typeof window>"u")return!1;try{return!localStorage.getItem("disclaimer_accepted")}catch{return!1}}),r=()=>{localStorage.setItem("disclaimer_accepted","true"),e(!1)};return t?d.jsx("div",{className:"fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-4",children:d.jsxs("div",{className:"bg-card border border-border rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl",children:[d.jsxs("div",{className:"flex items-center gap-3",children:[d.jsx("div",{className:"p-2 rounded-lg bg-warning/15",children:d.jsx(ql,{className:"w-6 h-6 text-warning"})}),d.jsx("h2",{className:"text-lg font-bold text-foreground",children:"Important Disclaimer"})]}),d.jsxs("div",{className:"space-y-3 text-sm text-muted-foreground leading-relaxed",children:[d.jsxs("p",{children:["⚠️ AI-generated insights are ",d.jsx("strong",{className:"text-foreground",children:"probabilistic and may be inaccurate"}),"."]}),d.jsxs("p",{children:["Do not rely solely on this information for financial decisions. This application is a ",d.jsx("strong",{className:"text-foreground",children:"market research and analysis tool"})," only."]}),d.jsxs("ul",{className:"list-disc list-inside space-y-1 text-xs",children:[d.jsx("li",{children:"All trading simulations use virtual money only"}),d.jsx("li",{children:"No real money is involved in any transaction"}),d.jsx("li",{children:"Past performance does not guarantee future results"}),d.jsx("li",{children:"Always consult a qualified financial advisor"})]})]}),d.jsx("button",{onClick:r,className:"w-full py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 active:scale-[0.98] transition-all",children:"I Understand — Continue"})]})}):null}function dw(){return d.jsxs("div",{className:"max-w-2xl mx-auto p-6 space-y-6",children:[d.jsxs("div",{className:"flex items-center gap-3",children:[d.jsx(jl,{className:"w-6 h-6 text-primary"}),d.jsx("h1",{className:"text-xl font-bold text-foreground",children:"Disclaimer & Terms"})]}),d.jsxs("div",{className:"bg-card rounded-lg border border-border p-6 space-y-4 text-sm text-muted-foreground leading-relaxed",children:[d.jsxs("section",{children:[d.jsx("h3",{className:"text-foreground font-semibold mb-2",children:"Market Analysis Tool"}),d.jsx("p",{children:"This application is an AI-powered market research and analysis dashboard. It provides probabilistic insights based on technical indicators, sentiment analysis, and machine learning models."})]}),d.jsxs("section",{children:[d.jsx("h3",{className:"text-foreground font-semibold mb-2",children:"Not Financial Advice"}),d.jsx("p",{children:"Nothing in this application constitutes financial advice, investment recommendation, or solicitation to buy or sell any financial instrument. All outputs are for informational and educational purposes only."})]}),d.jsxs("section",{children:[d.jsx("h3",{className:"text-foreground font-semibold mb-2",children:"Simulation Mode"}),d.jsx("p",{children:"All trading features operate in simulation mode using virtual currency. No real money is involved. Paper trading results do not reflect real market conditions including slippage, liquidity, and execution delays."})]}),d.jsxs("section",{children:[d.jsx("h3",{className:"text-foreground font-semibold mb-2",children:"AI Model Limitations"}),d.jsx("p",{children:"AI-generated insights are experimental model outputs. They are probabilistic in nature and may be inaccurate. The models may not account for all market factors, breaking news, or black swan events."})]}),d.jsxs("section",{children:[d.jsx("h3",{className:"text-foreground font-semibold mb-2",children:"Risk Warning"}),d.jsx("p",{children:"Financial markets carry inherent risk. Past performance does not guarantee future results. Always conduct your own research and consult a qualified financial advisor before making investment decisions."})]})]})]})}const kn=1280;function Uy(){const[t,e]=b.useState(void 0);return b.useEffect(()=>{const r=window.matchMedia(`(max-width: ${kn-1}px)`),n=()=>{e(window.innerWidth<kn)};return r.addEventListener("change",n),e(window.innerWidth<kn),()=>r.removeEventListener("change",n)},[]),!!t}const Ly=[{to:"/",label:"Stocks",icon:Nl},{to:"/crypto",label:"Crypto",icon:Ol},{to:"/charts",label:"Charts",icon:Ll},{to:"/backtest",label:"Backtest",icon:Ml},{to:"/portfolio",label:"Portfolio",icon:Ul}];function My(){const t=Uy(),e=Wn(),{user:r}=yt(),s=!r||["/reset-password"].includes(e.pathname)||e.pathname.startsWith("/stock/")||/^\/crypto\/[^/]+/.test(e.pathname),[i,a]=b.useState(!1);return b.useEffect(()=>{const o=()=>a(document.body.classList.contains("charts-fullscreen"));o();const c=new MutationObserver(o);return c.observe(document.body,{attributes:!0,attributeFilter:["class"]}),()=>c.disconnect()},[]),!t||s||i?null:d.jsx("div",{"data-mobile-bottom-nav":!0,className:"fixed bottom-0 left-0 right-0 z-[150] flex justify-center px-3 sm:px-5 pointer-events-none",style:{paddingBottom:"max(env(safe-area-inset-bottom, 0px), 10px)"},children:d.jsxs("nav",{className:"pointer-events-auto relative w-full max-w-[430px] sm:max-w-[560px] lg:max-w-[620px] rounded-full overflow-hidden",style:{background:"linear-gradient(180deg, hsl(var(--card) / 0.78) 0%, hsl(var(--background) / 0.9) 100%)",backdropFilter:"blur(36px) saturate(1.8)",WebkitBackdropFilter:"blur(36px) saturate(1.8)",border:"1px solid hsl(var(--border) / 0.22)",boxShadow:"0 12px 40px hsl(var(--background) / 0.55), 0 2px 12px hsl(var(--background) / 0.35), inset 0 1px 0 hsl(var(--foreground) / 0.06), inset 0 -1px 0 hsl(var(--background) / 0.4)"},children:[d.jsx("div",{className:"absolute inset-x-6 top-0 h-px",style:{background:"linear-gradient(90deg, transparent, hsl(var(--primary) / 0.28), transparent)"}}),d.jsx("div",{className:"flex items-stretch px-1.5 py-1.5 sm:px-2 sm:py-2",children:Ly.map(o=>{const c=o.to==="/"?e.pathname==="/":e.pathname.startsWith(o.to);return d.jsxs(Uc,{to:o.to,className:"relative flex-1 flex flex-col items-center justify-center min-h-[52px] sm:min-h-[58px] group",style:{WebkitTapHighlightColor:"transparent"},children:[d.jsx("div",{className:"absolute inset-x-1 inset-y-0.5 rounded-full transition-all duration-300 ease-out",style:{background:c?"linear-gradient(135deg, hsl(var(--primary) / 0.18) 0%, hsl(var(--accent) / 0.14) 100%)":"transparent",boxShadow:c?"0 0 24px hsl(var(--primary) / 0.22), inset 0 1px 0 hsl(var(--foreground) / 0.08), inset 0 0 0 1px hsl(var(--primary) / 0.18)":"none",opacity:c?1:0,transform:c?"scale(1)":"scale(0.85)"}}),d.jsx(o.icon,{className:"relative z-10 transition-all duration-300 ease-out",style:{width:c?22:20,height:c?22:20,color:c?"hsl(var(--primary))":"hsl(var(--muted-foreground) / 0.55)",filter:c?"drop-shadow(0 0 8px hsl(var(--primary) / 0.55))":"none",transform:`translateY(${c?-1:0}px)`},strokeWidth:c?2.3:1.8}),d.jsx("span",{className:"relative z-10 mt-0.5 text-[9.5px] sm:text-[10.5px] font-semibold transition-all duration-300 ease-out",style:{color:c?"hsl(var(--primary))":"hsl(var(--muted-foreground) / 0.5)",opacity:c?1:.85,fontFamily:'"Inter", -apple-system, "SF Pro Display", system-ui, sans-serif',letterSpacing:0},children:o.label}),d.jsx("div",{className:"absolute inset-1 rounded-full opacity-0 group-active:opacity-100 transition-opacity duration-150",style:{background:"hsl(var(--primary) / 0.08)"}})]},o.to)})})]})})}function jy(t=!1){const{pathname:e}=Wn();b.useEffect(()=>{de.isNativePlatform()&&(async()=>{try{const{StatusBar:r,Style:n}=await N(async()=>{const{StatusBar:s,Style:i}=await import("./index-BoOt8u8L.js");return{StatusBar:s,Style:i}},__vite__mapDeps([9,1,2,3,4,5]),import.meta.url);t?await r.hide():(await r.show(),await r.setOverlaysWebView({overlay:!1}),await r.setBackgroundColor({color:"#0B0F1A"}),await r.setStyle({style:n.Dark}))}catch{}})()},[e,t])}let Ir=null,ji=!1;async function mr(){if(Ir)return Ir;try{const{getAnalytics:t,isSupported:e}=await N(async()=>{const{getAnalytics:r,isSupported:n}=await import("./index.esm-CYdJsXx6.js");return{getAnalytics:r,isSupported:n}},__vite__mapDeps([10,1,2,3,4,5]),import.meta.url);return await e()?(Ir=t(ys()),Ir):null}catch(t){return console.warn("[analytics] web init failed",t),null}}async function cc(){if(!ji){ji=!0;try{if(de.isNativePlatform()){const{FirebaseAnalytics:t}=await N(async()=>{const{FirebaseAnalytics:e}=await import("./index-B3D-mqrV.js");return{FirebaseAnalytics:e}},__vite__mapDeps([11,1,2,3,4,5]),import.meta.url);await t.setEnabled({enabled:!0})}else await mr()}catch(t){console.warn("[analytics] init failed (ignored):",t)}}}async function Fy(t,e={}){try{if(de.isNativePlatform()){const{FirebaseAnalytics:r}=await N(async()=>{const{FirebaseAnalytics:n}=await import("./index-B3D-mqrV.js");return{FirebaseAnalytics:n}},__vite__mapDeps([11,1,2,3,4,5]),import.meta.url);await r.logEvent({name:t,params:e})}else{const r=await mr();if(!r)return;const{logEvent:n}=await N(async()=>{const{logEvent:s}=await import("./index.esm-CYdJsXx6.js");return{logEvent:s}},__vite__mapDeps([10,1,2,3,4,5]),import.meta.url);n(r,t,e)}}catch{}}async function lc(t,e){try{if(de.isNativePlatform()){const{FirebaseAnalytics:r}=await N(async()=>{const{FirebaseAnalytics:n}=await import("./index-B3D-mqrV.js");return{FirebaseAnalytics:n}},__vite__mapDeps([11,1,2,3,4,5]),import.meta.url);await r.setCurrentScreen({screenName:t,screenClassOverride:e||t})}else{const r=await mr();if(!r)return;const{logEvent:n}=await N(async()=>{const{logEvent:s}=await import("./index.esm-CYdJsXx6.js");return{logEvent:s}},__vite__mapDeps([10,1,2,3,4,5]),import.meta.url);n(r,"screen_view",{screen_name:t,screen_class:e||t})}}catch{}}async function By(t){try{if(de.isNativePlatform()){const{FirebaseAnalytics:e}=await N(async()=>{const{FirebaseAnalytics:r}=await import("./index-B3D-mqrV.js");return{FirebaseAnalytics:r}},__vite__mapDeps([11,1,2,3,4,5]),import.meta.url);await e.setUserId({userId:t})}else{const e=await mr();if(!e)return;const{setUserId:r}=await N(async()=>{const{setUserId:n}=await import("./index.esm-CYdJsXx6.js");return{setUserId:n}},__vite__mapDeps([10,1,2,3,4,5]),import.meta.url);r(e,t)}}catch{}}async function Vy(t,e){try{if(de.isNativePlatform()){const{FirebaseAnalytics:r}=await N(async()=>{const{FirebaseAnalytics:n}=await import("./index-B3D-mqrV.js");return{FirebaseAnalytics:n}},__vite__mapDeps([11,1,2,3,4,5]),import.meta.url);await r.setUserProperty({key:t,value:e})}else{const r=await mr();if(!r)return;const{setUserProperties:n}=await N(async()=>{const{setUserProperties:s}=await import("./index.esm-CYdJsXx6.js");return{setUserProperties:s}},__vite__mapDeps([10,1,2,3,4,5]),import.meta.url);n(r,{[t]:e})}}catch{}}const Fi=Object.freeze(Object.defineProperty({__proto__:null,initAnalytics:cc,logEvent:Fy,logScreenView:lc,setAnalyticsUserId:By,setAnalyticsUserProperty:Vy},Symbol.toStringTag,{value:"Module"}));function $y(){const t=Wn();b.useEffect(()=>{const e=t.pathname||"/";lc(e)},[t.pathname])}const oe=t=>b.lazy(async()=>{try{return await t()}catch(e){const r=String((e==null?void 0:e.message)||e);if((r.includes("Failed to fetch dynamically imported module")||r.includes("Importing a module script failed")||r.includes("error loading dynamically imported module"))&&typeof window<"u"){const s="__chunk_reloaded__";if(!sessionStorage.getItem(s))return sessionStorage.setItem(s,"1"),window.location.reload(),new Promise(()=>{})}throw e}}),qy=oe(()=>N(()=>import("./Index-7W68L501.js"),__vite__mapDeps([12,1,2,13,14,3,15,16,4,5,17,18,19,20]),import.meta.url)),Wy=oe(()=>N(()=>import("./Portfolio-DC_11wvs.js"),__vite__mapDeps([21,1,2,20,13,22,19,3,4,5]),import.meta.url)),Hy=oe(()=>N(()=>import("./CryptoPage-_LnuDNNg.js"),__vite__mapDeps([23,1,2,13,15,16,3,4,5,17,24,25,20,19]),import.meta.url)),zy=oe(()=>N(()=>import("./ChartsPage-Bznd8mFd.js"),__vite__mapDeps([26,1,2,20,13,4,27,28,24,3,5]),import.meta.url)),Bi=oe(()=>N(()=>import("./BacktestPage-D7sshD6Y.js"),__vite__mapDeps([29,1,2,20,13,27,4,22,19,3,24,5]),import.meta.url)),Gy=oe(()=>N(()=>import("./DisclaimerPage-5Won346j.js"),__vite__mapDeps([30,1,2,22,13,19,3,4,5]),import.meta.url)),Ky=oe(()=>N(()=>import("./PrivacyPolicy-BMDDm1Sm.js"),__vite__mapDeps([31,1,2,22,13,19,3,4,5]),import.meta.url)),Xy=oe(()=>N(()=>import("./TermsOfService-BmuxnPEC.js"),__vite__mapDeps([32,1,2,22,13,19,3,4,5]),import.meta.url)),Yy=oe(()=>N(()=>import("./SipPage-BoQtrVNr.js"),__vite__mapDeps([33,1,2,20,13,22,19,3,34,17,4,5]),import.meta.url)),Jy=oe(()=>N(()=>import("./StockDetailPage-FjwvBbwf.js"),__vite__mapDeps([35,1,2,20,13,4,27,34,17,14,18,36,3,5]),import.meta.url)),Zy=oe(()=>N(()=>import("./CryptoDetailPage-6RfFTR8o.js"),__vite__mapDeps([37,1,2,20,13,4,25,28,24,18,36,3,27,34,17,5]),import.meta.url)),Qy=oe(()=>N(()=>import("./CreditsPage-DlnYW3to.js"),__vite__mapDeps([38,1,2,20,13,22,19,3,17,4,5]),import.meta.url)),eb=oe(()=>N(()=>import("./PricingPage-B7inf2va.js"),__vite__mapDeps([39,1,2,20,13,22,19,3,17,4,5]),import.meta.url)),tb=oe(()=>N(()=>import("./ProfilePage-hElIu5qb.js"),__vite__mapDeps([40,1,2,20,13,3,4,5]),import.meta.url)),rb=oe(()=>N(()=>import("./ResetPasswordPage-D7fKpU65.js"),__vite__mapDeps([41,1,2,3,4,5]),import.meta.url)),dc=oe(()=>N(()=>import("./AuthCallbackPage-BY-FJ7-_.js"),__vite__mapDeps([42,1,2,3,4,5]),import.meta.url)),uc=oe(()=>N(()=>import("./NativeAuthRelay-BZaNvM2V.js"),__vite__mapDeps([43,1,2,3,4,5]),import.meta.url)),nb=oe(()=>N(()=>import("./NotFound-Bn41NY0D.js"),__vite__mapDeps([44,1,2]),import.meta.url)),sb=new Cc({defaultOptions:{queries:{staleTime:3*6e4,gcTime:30*6e4,refetchOnWindowFocus:!1,refetchOnMount:!1,retry:1}}}),ib={"/auth/callback":d.jsx(dc,{}),"/native-auth":d.jsx(uc,{})};function ab(){jy(!1),$y();const t=Gn(r=>r.loadFromDB),e=Kn(r=>r.loadFromDB);return b.useEffect(()=>{t(),e()},[e,t]),b.useEffect(()=>{const r=E.channel("global-paper-trades-sync").on("postgres_changes",{event:"*",schema:"public",table:"paper_trades"},n=>{const s=typeof n.new=="object"&&n.new&&"market"in n.new?n.new.market:typeof n.old=="object"&&n.old&&"market"in n.old?n.old.market:void 0;s==="crypto"?e():s==="stock"?t():(t(),e())}).subscribe();return()=>{E.removeChannel(r)}},[e,t]),null}const ob=()=>{b.useEffect(()=>{document.title="AlgoInsight v2.0 — AI Market Analysis",Pu(),Du();const e=window.location.hash;if(e&&e.includes("error=")){const n=new URLSearchParams(e.replace(/^#/,"")).get("error_description");n&&N(async()=>{const{toast:s}=await Promise.resolve().then(()=>_l);return{toast:s}},void 0,import.meta.url).then(({toast:s})=>{s.error(n.replace(/\+/g," "))}),window.location.hash="/"}},[]);const t=ib[window.location.pathname];return d.jsx(Nc,{client:sb,children:d.jsxs(xd,{children:[d.jsx(kd,{}),d.jsx(Tl,{}),d.jsx(Vd,{children:d.jsxs(Au,{children:[d.jsx(Oy,{}),t?d.jsx(b.Suspense,{fallback:d.jsx($n,{}),children:t}):d.jsxs(Lc,{children:[d.jsx(ab,{}),d.jsx(b.Suspense,{fallback:d.jsx($n,{}),children:d.jsxs(Mc,{children:[d.jsx(te,{path:"/",element:d.jsx(pe,{children:d.jsx(qy,{})})}),d.jsx(te,{path:"/portfolio",element:d.jsx(pe,{children:d.jsx(Wy,{})})}),d.jsx(te,{path:"/crypto",element:d.jsx(pe,{children:d.jsx(Hy,{})})}),d.jsx(te,{path:"/charts",element:d.jsx(pe,{children:d.jsx(zy,{})})}),d.jsx(te,{path:"/backtest",element:d.jsx(pe,{children:d.jsx(Bi,{})})}),d.jsx(te,{path:"/strategy-builder",element:d.jsx(pe,{children:d.jsx(Bi,{})})}),d.jsx(te,{path:"/sip",element:d.jsx(pe,{children:d.jsx(Yy,{})})}),d.jsx(te,{path:"/stock/:symbol",element:d.jsx(pe,{children:d.jsx(Jy,{})})}),d.jsx(te,{path:"/crypto/:pair",element:d.jsx(pe,{children:d.jsx(Zy,{})})}),d.jsx(te,{path:"/credits",element:d.jsx(pe,{children:d.jsx(Qy,{})})}),d.jsx(te,{path:"/pricing",element:d.jsx(pe,{children:d.jsx(eb,{})})}),d.jsx(te,{path:"/profile",element:d.jsx(pe,{children:d.jsx(tb,{})})}),d.jsx(te,{path:"/disclaimer",element:d.jsx(pe,{children:d.jsx(Gy,{})})}),d.jsx(te,{path:"/privacy",element:d.jsx(pe,{children:d.jsx(Ky,{})})}),d.jsx(te,{path:"/terms",element:d.jsx(pe,{children:d.jsx(Xy,{})})}),d.jsx(te,{path:"/reset-password",element:d.jsx(rb,{})}),d.jsx(te,{path:"/auth/callback",element:d.jsx(dc,{})}),d.jsx(te,{path:"/native-auth",element:d.jsx(uc,{})}),d.jsx(te,{path:"*",element:d.jsx(nb,{})})]})}),d.jsx(My,{})]})]})})]})})};var Vi;(function(t){t.General="General",t.ParentalGuidance="ParentalGuidance",t.Teen="Teen",t.MatureAudience="MatureAudience"})(Vi||(Vi={}));var $i;(function(t){t.SizeChanged="bannerAdSizeChanged",t.Loaded="bannerAdLoaded",t.FailedToLoad="bannerAdFailedToLoad",t.Opened="bannerAdOpened",t.Closed="bannerAdClosed",t.AdImpression="bannerAdImpression"})($i||($i={}));var qi;(function(t){t.TOP_CENTER="TOP_CENTER",t.CENTER="CENTER",t.BOTTOM_CENTER="BOTTOM_CENTER"})(qi||(qi={}));var Wi;(function(t){t.BANNER="BANNER",t.FULL_BANNER="FULL_BANNER",t.LARGE_BANNER="LARGE_BANNER",t.MEDIUM_RECTANGLE="MEDIUM_RECTANGLE",t.LEADERBOARD="LEADERBOARD",t.ADAPTIVE_BANNER="ADAPTIVE_BANNER",t.SMART_BANNER="SMART_BANNER"})(Wi||(Wi={}));var lt;(function(t){t.Loaded="interstitialAdLoaded",t.FailedToLoad="interstitialAdFailedToLoad",t.Showed="interstitialAdShowed",t.FailedToShow="interstitialAdFailedToShow",t.Dismissed="interstitialAdDismissed"})(lt||(lt={}));var Hi;(function(t){t.Loaded="onRewardedInterstitialAdLoaded",t.FailedToLoad="onRewardedInterstitialAdFailedToLoad",t.Showed="onRewardedInterstitialAdShowed",t.FailedToShow="onRewardedInterstitialAdFailedToShow",t.Dismissed="onRewardedInterstitialAdDismissed",t.Rewarded="onRewardedInterstitialAdReward"})(Hi||(Hi={}));var dt;(function(t){t.Loaded="onRewardedVideoAdLoaded",t.FailedToLoad="onRewardedVideoAdFailedToLoad",t.Showed="onRewardedVideoAdShowed",t.FailedToShow="onRewardedVideoAdFailedToShow",t.Dismissed="onRewardedVideoAdDismissed",t.Rewarded="onRewardedVideoAdReward"})(dt||(dt={}));var zi;(function(t){t.NOT_REQUIRED="NOT_REQUIRED",t.OBTAINED="OBTAINED",t.REQUIRED="REQUIRED",t.UNKNOWN="UNKNOWN"})(zi||(zi={}));var Gi;(function(t){t[t.DISABLED=0]="DISABLED",t[t.EEA=1]="EEA",t[t.NOT_EEA=2]="NOT_EEA",t[t.US=3]="US",t[t.OTHER=4]="OTHER"})(Gi||(Gi={}));const fe=Nt("AdMob",{web:()=>N(()=>import("./web-BQR7MqsE.js"),__vite__mapDeps([45,1,2,3,4,5]),import.meta.url).then(t=>new t.AdMobWeb)}),gr=Nt("PlayBilling");let ct=[],Ki=0;const cb=5*60*1e3,Xi=["algo_499"];function Mt(){return de.isNativePlatform()}async function hc(t=!1){if(!Mt())return[];if(!t&&ct.length>0&&Date.now()-Ki<cb)return ct;try{const e=await gr.getActiveSubscriptions();ct=JSON.parse(e.subscriptions||"[]"),Ki=Date.now();try{localStorage.setItem("__billing_subs",JSON.stringify({subs:ct,ts:Date.now()}))}catch{}return ct}catch(e){console.warn("Failed to fetch subscriptions:",e);try{const r=localStorage.getItem("__billing_subs");if(r){const{subs:n,ts:s}=JSON.parse(r);if(Date.now()-s<24*60*60*1e3)return ct=n,n}}catch{}return[]}}function lb(){if(ct.some(t=>Xi.includes(t.productId)))return!0;try{const t=localStorage.getItem("__billing_subs");if(t){const{subs:e,ts:r}=JSON.parse(t);if(Date.now()-r<24*60*60*1e3)return e.some(n=>Xi.includes(n.productId))}}catch{}return!1}async function uw(t,e){var r;if(!Mt())return null;try{const n=await gr.purchaseSubscription({productId:t,offerToken:e});return await hc(!0),n}catch(n){if((r=n==null?void 0:n.message)!=null&&r.includes("cancelled"))return null;throw n}}async function hw(t){var e;if(!Mt())return null;try{return await gr.purchaseInApp({productId:t})}catch(r){if((e=r==null?void 0:r.message)!=null&&e.includes("cancelled"))return null;throw/Purchase failed:\s*7|ITEM_ALREADY_OWNED|already owned/i.test((r==null?void 0:r.message)||"")?new Error("This credit pack is already owned but not consumed yet. Recover pending purchase first, then try again."):r}}async function pw(){if(!Mt())return[];try{const t=await gr.getInAppPurchases();return JSON.parse(t.purchases||"[]")}catch(t){return console.warn("Failed to fetch in-app purchases:",t),[]}}async function fw(t){if(!Mt())return!1;try{return(await gr.consumePurchase({purchaseToken:t})).consumed}catch{return!1}}async function db(){Mt()&&await hc(!0)}let qn=!1,Yi=!1,xe=!1,Re=!1,qe=!1,pc=0;const bs=!1,ub=5500,hb=3e3,pb={interstitial:"ca-app-pub-8367984144739081/7653194773",rewarded:"ca-app-pub-8367984144739081/5710658769"},fc=pb;function mc(){return de.isNativePlatform()}function gc(){return lb()}function vt(){return mc()&&qn&&!gc()}function It(){qe=!1,pc=Date.now()}async function yc(t,e,r=150){const n=Date.now();for(;Date.now()-n<e;){if(t())return!0;await new Promise(s=>setTimeout(s,r))}return t()}function fb(){Yi||(Yi=!0,fe.addListener(lt.Loaded,()=>{xe=!0}),fe.addListener(lt.Showed,()=>{qe=!0}),fe.addListener(lt.Dismissed,()=>{xe=!1,It(),setTimeout(()=>or().catch(()=>{}),1200)}),fe.addListener(lt.FailedToShow,()=>{xe=!1,It(),setTimeout(()=>or().catch(()=>{}),1200)}),fe.addListener(lt.FailedToLoad,()=>{xe=!1}),fe.addListener(dt.Loaded,()=>{Re=!0}),fe.addListener(dt.Showed,()=>{qe=!0}),fe.addListener(dt.Dismissed,()=>{Re=!1,It(),setTimeout(()=>cr().catch(()=>{}),1200)}),fe.addListener(dt.FailedToShow,()=>{Re=!1,It(),setTimeout(()=>cr().catch(()=>{}),1200)}),fe.addListener(dt.FailedToLoad,()=>{Re=!1}))}async function mb(){if(!(!mc()||qn)&&!gc())try{await fe.initialize({initializeForTesting:bs}),qn=!0,fb(),gb()}catch(t){console.warn("AdMob init failed:",t==null?void 0:t.message)}}function gb(){vt()&&(or().catch(()=>{}),cr().catch(()=>{}))}async function or(){if(!(!vt()||xe))try{const t={adId:fc.interstitial,isTesting:bs};await fe.prepareInterstitial(t),xe=!0}catch(t){xe=!1,console.warn("Interstitial load failed:",t==null?void 0:t.message)}}async function cr(){if(!(!vt()||Re))try{const t={adId:fc.rewarded,isTesting:bs};await fe.prepareRewardVideoAd(t),Re=!0}catch(t){Re=!1,console.warn("Rewarded ad load failed:",t==null?void 0:t.message)}}async function Qr(){if(!vt())return{granted:!0,adShown:!1,message:"disabled"};if(qe)return{granted:!0,adShown:!1,message:"already-showing"};try{return!xe&&(await or().catch(()=>{}),!await yc(()=>xe,5e3))?{granted:!0,adShown:!1,message:"not-ready"}:(qe=!0,await fe.showInterstitial(),xe=!1,{granted:!0,adShown:!0})}catch(t){return xe=!1,It(),console.warn("Interstitial show failed:",t==null?void 0:t.message),or().catch(()=>{}),{granted:!0,adShown:!1}}}async function mw(t="Feature"){if(!vt())return{granted:!0,adShown:!1,message:"disabled"};if(qe)return{granted:!0,adShown:!1,message:"already-showing"};try{return!Re&&(await cr().catch(()=>{}),!await yc(()=>Re,3500))?{granted:!0,adShown:!1,message:"not-ready"}:(qe=!0,await fe.showRewardVideoAd(),Re=!1,{granted:!0,adShown:!0})}catch(e){return Re=!1,It(),console.warn("Rewarded ad show failed:",e==null?void 0:e.message),cr().catch(()=>{}),{granted:!0,adShown:!1}}}async function gw(){return Qr()}async function yw(){return Qr()}async function yb(){return vt()?(await new Promise(t=>setTimeout(t,ub)),qe?{granted:!0,adShown:!1,message:"already-showing"}:Qr()):{granted:!0,adShown:!1,message:"disabled"}}async function bb(){return vt()?qe?{granted:!0,adShown:!1,message:"already-showing"}:Date.now()-pc<hb?{granted:!0,adShown:!1,message:"resume-suppressed"}:Qr():{granted:!0,adShown:!1,message:"disabled"}}if(de.isNativePlatform()){const t=()=>{};console.log=t,console.debug=t,console.info=t}async function wb(){if(de.isNativePlatform())try{const{StatusBar:t,Style:e}=await N(async()=>{const{StatusBar:r,Style:n}=await import("./index-BoOt8u8L.js");return{StatusBar:r,Style:n}},__vite__mapDeps([9,1,2,3,4,5]),import.meta.url);await t.setOverlaysWebView({overlay:!1}),await t.setBackgroundColor({color:"#0B0F1A"}),await t.setStyle({style:e.Dark})}catch{}}wb();cc().catch(t=>console.warn("Analytics init error (ignored):",t));de.isNativePlatform()&&setTimeout(async()=>{try{await db(),await mb(),yb().catch(()=>{})}catch(t){console.warn("Monetization init error (ignored):",t)}},0);de.isNativePlatform()&&N(async()=>{const{App:t}=await Promise.resolve().then(()=>Eu);return{App:t}},void 0,import.meta.url).then(({App:t})=>{t.addListener("appStateChange",({isActive:e})=>{e&&bb().catch(()=>{})})}).catch(()=>{});const bc=t=>{if(/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(t)){const e="__staleChunkReloadedAt",r=Number(sessionStorage.getItem(e)||0);Date.now()-r>1e4&&(sessionStorage.setItem(e,String(Date.now())),window.location.reload())}};window.addEventListener("vite:preloadError",()=>window.location.reload());window.addEventListener("error",t=>bc(t.message||""));window.addEventListener("unhandledrejection",t=>{const e=t.reason&&(t.reason.message||String(t.reason))||"";bc(e)});aa(document.getElementById("root")).render(d.jsx(ob,{}));export{Hb as $,Nl as A,Ol as B,de as C,dw as D,Kb as E,Ml as F,mm as G,zb as H,wt as I,Ze as J,Qe as K,Fl as L,Ee as M,iw as N,Rr as O,et as P,Dp as Q,nw as R,Bl as S,$l as T,tw as U,Xb as V,Yn as W,la as X,Bb as Y,Hn as Z,N as _,Gn as a,Ua as a$,Of as a0,Mb as a1,Fb as a2,Wb as a3,Gb as a4,sw as a5,jb as a6,Zb as a7,Qb as a8,Jb as a9,Ta as aA,jl as aB,kb as aC,yw as aD,xb as aE,_u as aF,Ob as aG,xd as aH,Ab as aI,Eb as aJ,Rd as aK,jy as aL,Pb as aM,Nb as aN,Cb as aO,Bd as aP,ue as aQ,Ls as aR,Hl as aS,La as aT,W as aU,lr as aV,Ba as aW,Pt as aX,Wu as aY,Gu as aZ,Oa as a_,rf as aa,Yb as ab,hm as ac,om as ad,ow as ae,aw as af,Af as ag,$e as ah,ew as ai,hi as aj,Yf as ak,To as al,vo as am,Ll as an,Ul as ao,zi as ap,Ws as aq,Ub as ar,iu as as,Fr as at,Aa as au,Xn as av,Wl as aw,su as ax,Db as ay,Rl as az,Kn as b,bt as b0,Be as b1,Pe as b2,De as b3,Lb as b4,We as b5,_l as b6,gw as c,Ae as d,ql as e,gt as f,Vl as g,mw as h,pw as i,hw as j,fw as k,Uy as l,Rb as m,Us as n,lw as o,uw as p,Nt as q,cw as r,E as s,mu as t,yt as u,eg as v,$b as w,qb as x,Vb as y,rw as z};
