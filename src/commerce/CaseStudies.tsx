import {Link,useParams} from "react-router-dom";
import Seo from "../components/ui/Seo";
import {ButtonLink,PageIntro} from "./Shell";
const cases=[
 {slug:"race-timing-pcb",title:"Race timing electronics",image:"/redesign/race-timing-board-angle.webp",intro:"Two radio systems, a display and several power rails share a single timing board.",constraint:"The brief called for a 2.4 GHz link alongside a separate 125 kHz system. The LCD, buttons and cable connections also had to fit the timing box.",decision:"The design uses an nRF52840 and separate regulated supplies. Connector placement along the edges leaves room for the wiring and puts the controls within reach of the enclosure openings.",result:"The PCB render shows the revised connector layout and component placement. Range, electrical noise and regulatory compliance need measurements on assembled hardware.",link:"/services/custom-pcb-design",action:"Discuss a custom PCB"},
 {slug:"smart-cube-ble",title:"A 17 mm Bluetooth assembly",image:"/cv_assets/smart-cube-portfolio.webp",intro:"A compact connected cube needed a low-power wireless design in a space just 17 mm across.",constraint:"The starting point was a set of product photographs. The design had to accommodate the electronics, board connections and mechanical interfaces in a small volume.",decision:"A low-power Nordic controller provides Bluetooth Low Energy connectivity. Splitting the electronics across interconnected boards with flex sections made it possible to use several planes inside the device.",result:"This render shows one board in the assembly. The next checks for this type of product are physical fit, radio performance inside the housing and current consumption in sleep and active modes.",link:"/services/electronics-prototype-development",action:"Plan a working prototype"}
];
export function CaseLinks(){return <div className="work-grid">{cases.map(c=><Link key={c.slug} to={"/work/"+c.slug}><figure><img src={c.image} alt={c.title+" PCB render"} loading="lazy"/><figcaption><h2>{c.title}</h2><p>{c.intro}</p><span className="text-link">Explore the design →</span></figcaption></figure></Link>)}</div>}
export function CaseStudy(){
 const {slug}=useParams(),c=cases.find(v=>v.slug===slug);
 if(!c)return <div className="page-wrap"><PageIntro label="404" title="Project not found" /><ButtonLink to="/work">See projects</ButtonLink></div>;
 return <article className="page-wrap narrow"><Seo title={c.title} description={c.intro} image={c.image} url={"/work/"+c.slug}/>
 <Link className="back-link" to="/work">← Selected work</Link>
 <PageIntro title={c.title} label="PROJECT STUDY"><p>{c.intro}</p></PageIntro>
 <img className="case-photo" src={c.image} alt={c.title+" · design render"} />
 <div className="prose"><h2>The constraint</h2><p>{c.constraint}</p><h2>The design decision</h2><p>{c.decision}</p><h2>What the render shows</h2><p>{c.result}</p></div>
 <div className="actions"><ButtonLink to={c.link}>{c.action}</ButtonLink></div></article>
}
