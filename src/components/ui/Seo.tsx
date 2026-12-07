import {localizedPath,useLocale} from "../../i18n/locale";
import { Helmet } from "react-helmet-async";

interface SeoProps {
  title: string;
  description?: string;
  image?: string;
  url?: string;
  type?: "website" | "article";
  publishedTime?: string;
  tags?: string[];
}

const SITE_NAME = "Capistor Technologies";
const SITE_URL = "https://capistortechnologies.com";
const DEFAULT_DESCRIPTION =
  "Custom embedded systems, PCB design, and industrial technology solutions — engineered for production.";
const DEFAULT_IMAGE = `${SITE_URL}/redesign/race-timing-board-angle.webp`;

export default function Seo({
  title,
  description = DEFAULT_DESCRIPTION,
  image = DEFAULT_IMAGE,
  url,
  type = "website",
  publishedTime,
  tags,
}: SeoProps) {
  const {lang,t}=useLocale();
  title=t(title);
  description=t(description);
  const fullTitle = title.includes(SITE_NAME) ? title : `${title} — ${SITE_NAME}`;
  const path = new URL(url || (typeof window!=="undefined"?window.location.pathname:"/"),SITE_URL).pathname;
  const en = SITE_URL+localizedPath(path,"en");
  const ar = SITE_URL+localizedPath(path,"ar");
  const fullUrl = lang==="ar"?ar:en;
  const fullImage = image.startsWith("http") ? image : `${SITE_URL}${image}`;

  return (
    <Helmet>
      <title>{fullTitle}</title>
      <link rel="alternate" hrefLang="en" href={en}/>
      <link rel="alternate" hrefLang="ar" href={ar}/>
      <link rel="alternate" hrefLang="x-default" href={en}/>
      <meta property="og:locale" content={lang==="ar"?"ar_AE":"en_AE"}/>
      {url === "/" && <script type="application/ld+json">{JSON.stringify({
        "@context":"https://schema.org","@type":"Organization",name:SITE_NAME,
        legalName:"CAPISTOR TECHNOLOGIES - FZCO",url:SITE_URL,
        address:{"@type":"PostalAddress",addressLocality:"Dubai",addressCountry:"AE"}
      })}</script>}
      {url && /^\/(services|work|journal)\//.test(url) && <script type="application/ld+json">{JSON.stringify({
        "@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[
          {"@type":"ListItem",position:1,name:"Capistor",item:SITE_URL+localizedPath("/",lang)},
          {"@type":"ListItem",position:2,name:t(url.split("/")[1]),item:SITE_URL+localizedPath("/"+url.split("/")[1],lang)},
          {"@type":"ListItem",position:3,name:title,item:fullUrl}
        ]
      }).replace(/</g,"\\u003c")}</script>}
      <meta name="description" content={description} />
      <link rel="canonical" href={fullUrl} />

      {/* Open Graph */}
      <meta property="og:type" content={type} />
      <meta property="og:site_name" content={SITE_NAME} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={fullUrl} />
      <meta property="og:image" content={fullImage} />

      {publishedTime && type === "article" && (
        <meta property="article:published_time" content={publishedTime} />
      )}
      {tags?.map((tag) => (
        <meta key={tag} property="article:tag" content={tag} />
      ))}

      {/* Twitter */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={fullImage} />
    </Helmet>
  );
}
