import { IntroLogo } from "./intro-logo";
import "./intro.css";

/**
 * Ana sayfanin acilis animasyonu. HTML'de gizli gelir; hemen ardindaki satir ici betik ilk boyamadan
 * once acip acmayacagina karar verir, boylece sayfa once gorunup sonra ustu kapanmaz ve acilis
 * JS paketini beklemez. Hareket CSS'tir, bitince betik yeniden gizler (dugum kalir: React agaci bozulmaz).
 *
 * Kural: siteye her GELISTE bir kez oynar (adres cubugu, yer imi, baska siteden baglanti, yeni sekme).
 * Oynamaz: yenileme ve geri/ileri, site ici gezinme, ana sayfa disindaki adresler (Google'dan oyun
 * sayfasina gelen icerigi hemen gorur), azaltilmis hareket, botlar ve olcum araclari, reklamdan gelen
 * ziyaret (reklamda gecen her saniye cikis orani demek). Tiklama ya da Esc gecer.
 *
 * Sayfa henuz gorunmuyorsa (Chrome adres cubugunda yazarken on cizer, baglanti arka sekmede acilir) perde
 * ilk karede bekler ve sayfa gorununce baslar; yoksa animasyon kimse bakmazken oynayip bitiyordu.
 */
const SCRIPT = `(function(){try{
var el=document.getElementById("site-intro");if(!el)return;
if(!/^\\/(tr|en-US)?\\/?$/.test(location.pathname))return;
if(/[?&](fbclid|gclid|ttclid|utm_[a-z]+)=/.test(location.search))return;
if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
if(navigator.webdriver||/bot|crawl|spider|lighthouse|pagespeed|headless|prerender/i.test(navigator.userAgent))return;
var nav=performance.getEntriesByType("navigation")[0];
if(nav&&nav.type!=="navigate"&&nav.type!=="prerender")return;
if(document.referrer&&document.referrer.indexOf(location.origin+"/")===0)return;
var root=document.documentElement,done=false;
var end=function(){if(done)return;done=true;el.hidden=true;removeEventListener("keydown",key);};
var skip=function(){el.setAttribute("data-skip","");setTimeout(end,220);};
var key=function(e){if(e.key==="Escape")skip();};
var start=function(){el.removeAttribute("data-wait");root.setAttribute("data-intro","");setTimeout(function(){root.removeAttribute("data-intro")},4500);
el.addEventListener("click",skip);addEventListener("keydown",key);
el.addEventListener("animationend",function(e){if(e.animationName==="si-right")end();});
setTimeout(end,4500);};
el.setAttribute("data-wait","");el.hidden=false;
if(document.prerendering)document.addEventListener("prerenderingchange",start,{once:true});
else if(document.visibilityState==="hidden")document.addEventListener("visibilitychange",start,{once:true});
else start();
}catch(e){}})();`;

export function SiteIntro() {
    return (
        <>
            <div id="site-intro" className="si" hidden aria-hidden suppressHydrationWarning>
                <div className="si-panel si-panel-l">
                    <span className="si-pillar" />
                </div>
                <div className="si-panel si-panel-r">
                    <span className="si-pillar" />
                </div>
                <IntroLogo id="si" className="si-logo" />
            </div>
            <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
        </>
    );
}
