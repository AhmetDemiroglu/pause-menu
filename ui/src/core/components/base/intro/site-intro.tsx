import { IntroLogo } from "./intro-logo";
import "./intro.css";

/**
 * Ana sayfanin acilis animasyonu. HTML'de gizli gelir; hemen ardindaki satir ici betik ilk boyamadan
 * once acip acmayacagina karar verir, boylece sayfa once gorunup sonra ustu kapanmaz ve acilis
 * JS paketini beklemez. Hareket CSS'tir, suresi bitince betik yeniden gizler (dugum kalir: React agaci
 * bozulmaz).
 *
 * Oynamadigi durumlar: ana sayfa disindaki adresler (Google'dan oyun sayfasina gelen ziyaretci icerigi
 * hemen gorur), ayni sekmede ikinci acilis, azaltilmis hareket, botlar ve olcum araclari, reklamdan
 * gelen ziyaret (reklamda gecen her saniye cikis orani demek). Tiklama ya da tus acilisi gecer.
 */
const SCRIPT = `(function(){try{
var el=document.getElementById("site-intro");if(!el)return;
if(!/^\\/(tr|en-US)?\\/?$/.test(location.pathname))return;
if(/[?&](fbclid|gclid|ttclid|utm_[a-z]+)=/.test(location.search))return;
if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
if(navigator.webdriver||/bot|crawl|spider|lighthouse|pagespeed|headless|prerender/i.test(navigator.userAgent))return;
if(sessionStorage.getItem("pm-intro"))return;
sessionStorage.setItem("pm-intro","1");
el.hidden=false;
var root=document.documentElement;root.setAttribute("data-intro","");setTimeout(function(){root.removeAttribute("data-intro")},4500);
var end=function(){el.hidden=true;removeEventListener("keydown",skip);};
var skip=function(){el.setAttribute("data-skip","");setTimeout(end,220);};
el.addEventListener("click",skip);addEventListener("keydown",skip);
el.addEventListener("animationend",function(e){if(e.animationName==="si-right")end();});
setTimeout(end,4000);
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
