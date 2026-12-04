import { Link } from "react-router-dom";
import { cvData } from "../../../data/cvData";
import Seo from "../../ui/Seo";
import Capabilities from "./Capabilities";

const projects = [

  {
    title: "ESP32 thermal controller",
    image: "/cv_assets/peltier-controller.webp",
    alt: "Angled render of the ESP32 thermal controller circuit board",
    description: "An updated PCB for a Peltier cooling system, with fan outputs and thermistor sensing. The revision focuses on EMC design considerations and is awaiting laboratory validation.",
    skills: "ESP32 · Thermal control · PCB layout",
  },
  {
    title: "Race timing electronics",
    image: "/redesign/race-timing-board.webp",
    alt: "Purple race timing board render showing its connectors and components",
    description: "A timing-box PCB design for athlete tracking, with an RF section and wired interfaces. The render shows component placement and connector access on the revised board.",
    skills: "PCB layout · RF integration · Mechanical fit",
  },
  {
    title: "Restaurant call pager",
    image: "/product_images/pager/exploded_pager.jpeg",
    alt: "Exploded view of a restaurant pager enclosure and circuit board",
    description: "A compact tabletop device concept that brings together a custom PCB and enclosure. The exploded view shows how the electronics fit into the assembly.",
    skills: "PCB design · Enclosure design · Assembly",
  },
  {
    title: "Incubator controller PCB",
    image: "/cv_assets/incubator_PCB_Product_pcb_i_made_while_freelancing.png",
    alt: "Circuit board developed for an incubator controller",
    description: "A client PCB project that brought the incubator’s control electronics onto a dedicated board. My contribution focused on the board design.",
    skills: "PCB design · Embedded control · Client hardware",
  },
  {
    title: "Basketball shot timer",
    image: "/products/basketball-shot-timer-pcb.webp",
    alt: "Render of the circular basketball shot timer PCB",
    description: "An ATmega328P timer board design with USB-C, LiPo power, and display, sound and button interfaces. The design is still in development.",
    skills: "AVR · Battery power · Display and button interfaces",
  },
  {
    title: "Pomodoro timer electronics",
    image: "/cv_assets/clock_pomodorino_embedded_project_while_freelancing_pcb_picture.jpg",
    alt: "Circuit board for a Pomodoro timer project",
    description: "A freelance embedded project built around a dedicated timer PCB. The board photo shows the electronics behind the device.",
    skills: "Embedded electronics · Timer design · PCB design",
  },
  {
    title: "GPS tracking prototype",
    image: "/cv_assets/GPS_tracker_I_helpedmake_at_fambzzhh.png",
    alt: "GPS tracker prototype from the FAMBZZHH lab",
    description: "I contributed to a GPS tracker prototype as part of the FAMBZZHH lab team.",
    skills: "GPS · Embedded prototyping · Team R&D",
  },
  {
    title: "STM32 scanning projector",
    image: "/cv_assets/receiving_award_picture_comsats_final_year_project_exhibition.png",
    alt: "Shoaib receiving the final-year project exhibition award",
    description: "A final-year project that used STM32 timing and galvo control to project test patterns. It placed first at the COMSATS final-year project exhibition.",
    skills: "STM32 · Real-time control · Signal generation",
  },
];

const moreProjects = [
  {
    title: "CapiWatch ESP32 smartwatch",
    image: "capiwatch",
    description: "An ESP32 smartwatch design with schematic, PCB and printable enclosure files. The repository documents the electronics and mechanical design together.",
    skills: "ESP32 · Wearable electronics · Printable enclosure",
    repo: "Smart-Watch-ESP32-CapiWatch",
  },
  {
    title: "Smart Cube board assembly",
    image: "smart-cube",
    description: "A set of interconnected boards and flex sections for a compact assembly. The render shows one board from the design.",
    skills: "Multi-board layout · Flex PCB · Mechanical integration",
    repo: "smart-cube-multi-pcb-flex-assembly",
  },
  {
    title: "AIR780EG cellular modem board",
    image: "cellular-modem",
    description: "A cellular development board design that pairs the AIR780EG module with an MCP73831 LiPo charger.",
    skills: "Cellular IoT · Battery charging · PCB layout",
    repo: "air780eg-cellular-modem-board",
  },
  {
    title: "Compact USB joystick controller",
    image: "usb-joystick",
    description: "A compact PCB for a USB joystick interface, with front and back board views in the project files.",
    skills: "USB · Input controls · PCB layout",
    repo: "usb-joystick-controller",
  },
  {
    title: "Capistor QX RP2040 carrier",
    image: "rp2040-carrier",
    description: "A carrier board design for the RP2040 Pico, with breakout connections and onboard power.",
    skills: "RP2040 · Carrier board · Power integration",
    repo: "qx-rp2040-carrier",
  },
];

export default function CVPage() {
  const { personalInfo, experience, education, awards } = cvData;
  return (
    <div className="page-wrap cv-portfolio">
      <Seo title="Shoaib Mustafa | Embedded Systems & PCB Designer" url="/cv" description="Selected hardware projects and experience in embedded systems, PCB design and product prototyping." image="/cv_assets/peltier-controller.webp" />
      <header className="cv-hero">
        <div>
          <h1>{personalInfo.name}</h1>
          <p className="cv-role">Embedded Systems & PCB Designer</p>
          <p>I run Capistor Technologies in the UAE. I work with clients on PCB design, embedded electronics and the practical decisions that take an idea toward a working prototype.</p>
          <div className="actions">
            <a className="button" href="#cv-projects">View projects</a>
            <a className="button secondary" href="#cv-capabilities">See capabilities</a>
            <a className="button secondary" href={personalInfo.linkedin} target="_blank" rel="noreferrer">LinkedIn</a>
          </div>
        </div>
        <img src="/cv_assets/my_picture.png" alt="Shoaib Mustafa" />
      </header>

      <section className="cv-section" id="cv-projects">
        <h2>Selected hardware projects</h2>
        <div className="cv-project-grid">
          {projects.map((project) => (
            <article key={project.title} className="cv-project">
              <a href={project.image} target="_blank" rel="noreferrer" aria-label={`Open full-size image for ${project.title}`}>
                <img src={project.image} alt={project.alt} loading="lazy" />
              </a>
              <div>
                <h3>{project.title}</h3>
                <p>{project.description}</p>
                <p className="cv-skills">{project.skills}</p>
              </div>
            </article>
          ))}
        </div>
        <h3 className="cv-more-title">More hardware designs</h3>
        <div className="cv-project-grid">
          {moreProjects.map((project) => (
            <article key={project.repo} className="cv-project">
              <a href={`/cv_assets/${project.image}.webp`} target="_blank" rel="noreferrer" aria-label={`Open image for ${project.title}`}>
                <img src={`/cv_assets/${project.image}.webp`} alt={project.title} loading="lazy" />
              </a>
              <div>
                <h4>{project.title}</h4>
                <p>{project.description}</p>
                <p className="cv-skills">{project.skills}</p>
                <a className="text-link" href={`https://github.com/manhoosbilli1/${project.repo}`} target="_blank" rel="noreferrer">View project files</a>
              </div>
            </article>
          ))}
        </div>
        <div className="actions">
          <Link className="text-link" to="/work">Explore more of Capistor’s work</Link>
          <a className="text-link" href="https://www.fiverr.com/shoaibmustafa7" target="_blank" rel="noreferrer">View my Fiverr profile</a>
        </div>
      </section>

      <Capabilities />

      <section className="cv-section">
        <h2>Professional experience</h2>
        <div className="cv-experience">
          <article>
            <p className="cv-skills">Current · United Arab Emirates</p>
            <h3>Founder and Hardware Designer · Capistor Technologies</h3>
            <p>Scope hardware projects with clients, review designs before fabrication, and prepare PCB, enclosure and manufacturing deliverables according to each project’s requirements.</p>
          </article>
          {experience.map((role) => (
            <article key={role.id}>
              <p className="cv-skills">{role.duration} · {role.location}</p>
              <h3>{role.title} · {role.company}</h3>
              <p>{role.company === "Freelance" ? "Designed custom PCBs, firmware and enclosures for client projects, from early prototypes to documented handoffs." : role.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="cv-section cv-background">
        <div>
          <h2>Education</h2>
          <ul>{education.filter((entry) => entry.type === "Degree").map((entry) => <li key={entry.id}>{entry.degree} · {entry.institution}</li>)}</ul>
        </div>
        <div>
          <h2>Selected recognition</h2>
          <ul>{awards.slice(0, 3).map((award) => <li key={award.title}>{award.title} · {award.issuer}</li>)}</ul>
        </div>
      </section>

      <section className="cv-section cv-contact">
        <h2>Have a hardware project in mind?</h2>
        <Link className="button" to="/services">Explore Capistor services</Link>
        <a className="text-link" href="mailto:inquiry@capistortechnologies.com">Email Capistor</a>
      </section>
    </div>
  );
}
