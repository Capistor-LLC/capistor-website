import {useCopy} from "../i18n/locale";
import {articleCopy,localizedPath,useLocale} from "../i18n/locale";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { Helmet } from "react-helmet-async";
import { supabase, hasSupabase, DbBlogPost } from "../lib/supabase";
import Seo from "../components/ui/Seo";
import { PageIntro, ButtonLink, Arrow } from "./Shell";
import { articles } from "./articles";
import { useBuildContent } from "./BuildContent";
export function Journal() {
  const tr=useCopy();
  const [posts, setPosts] = useState<DbBlogPost[]>(
    useBuildContent().posts || [],
  );
  useEffect(() => {
    if (hasSupabase)
      supabase
        .from("blog_posts")
        .select("*")
        .eq("is_published", true)
        .order("published_at", { ascending: false })
        .limit(24)
        .then(({ data }) => {
          if (data) setPosts(data);
        });
  }, []);
  return (
    <div className="page-wrap">
      <Seo
        title={tr("Hardware planning & PCB design journal")}
        url="/journal"
        description={tr("Practical guides to hardware briefs, PCB reviews and buying engineering files. Clear starting points for your next electronics project.")}
      />
      <PageIntro
        label={tr("FROM THE WORKBENCH")}
        title={tr("Understand more. Build with purpose.")}
      >
        <p>
          {tr("Practical notes on the decisions that happen before, during and after a hardware project.")}
        </p>
      </PageIntro>
      <div className="journal-grid">
        {[
          ...posts.map((p) => ({
            slug: p.slug,
            title: p.title,
            category: p.tags?.[0] || "Engineering",
            minutes: p.reading_minutes || 3,
            excerpt: p.excerpt,
            href: `/blog/${p.slug}`,
          })),
          ...articles.map((a) => ({ ...a, href: `/journal/${a.slug}` })),
        ].map((a) => (
          <Link to={a.href} className="journal-card" key={a.href}>
            <p className="eyebrow">
              {tr(a.category)} · {a.minutes} {tr("MIN READ")}
            </p>
            <h2>{tr(a.title)}</h2>
            <p>{tr(a.excerpt??"")}</p>
            <span>
              {tr("Read the article")} <Arrow />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
export function Article() {
  const tr=useCopy();
  const {lang}=useLocale();
  const { slug } = useParams();
  const a = articles.find((a) => a.slug === slug);
  if (!a)
    return (
      <div className="page-wrap">
        <PageIntro label={tr("JOURNAL")} title={tr("Article not found")} />
        <ButtonLink to="/journal">{tr("Return to the journal")}</ButtonLink>
      </div>
    );
  const schema = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: tr(a.title),
    description: tr(a.excerpt??""),
    author: { "@type": "Organization", name: "Capistor editorial" },
    publisher: { "@type": "Organization", name: "Capistor Technologies" },
    mainEntityOfPage: `https://capistortechnologies.com${localizedPath("/journal",lang)}/${a.slug}`,
  };
  return (
    <div className="page-wrap narrow">
      <Seo
        title={tr(a.title)}
        description={tr(a.excerpt??"")}
        type="article"
        url={`/journal/${a.slug}`}
      />
      <Helmet>
        <script type="application/ld+json">
          {JSON.stringify(schema).replace(/</g, "\\u003c")}
        </script>
      </Helmet>
      <Link className="back-link" to="/journal">
        {tr("← Journal")}
      </Link>
      <PageIntro
        label={`${tr(a.category)} · ${a.minutes} ${tr("MIN READ")}`}
        title={tr(a.title)}
      >
        <p>{tr(a.excerpt??"")}</p>
        <p className="micro">
          {tr("Capistor editorial · Practical guidance, with the scope limits stated below.")}
        </p>
      </PageIntro>
      <article className="prose">
        <ReactMarkdown>{articleCopy(a.body,tr)}</ReactMarkdown>
      </article>
      <section className="section">
        <h2>{tr("Make it specific to your project.")}</h2>
        <p style={{ margin: "20px 0" }}>
          {tr("A focused conversation can help turn these questions into a useful next step.")}
        </p>
        <ButtonLink to="/services/hardware-idea-review">
          {tr("Explore a hardware idea review")}
        </ButtonLink>
      </section>
    </div>
  );
}
