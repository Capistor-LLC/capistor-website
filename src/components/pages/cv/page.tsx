import {useCopy} from "../../../i18n/locale";
import { Link } from "react-router-dom";
import { cvData } from "../../../data/cvData";
import Seo from "../../ui/Seo";
import Capabilities from "./Capabilities";
import ProjectGallery from "./ProjectGallery";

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
    image: "/redesign/race-timing-board-angle.webp",
    alt: "Angled render of the purple race timing PCB with its edge connectors",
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
    title: "Digiwatch M1 smartwatch",
    image: "digiwatch-exploded",
    description: "A compact ESP32-S3 wearable prototype with Wi-Fi, Bluetooth, an LCD, tactile controls and LiPo charging.",
    skills: "ESP32 · Wearable electronics · Printable enclosure",
  },
  {
    title: "Smart Cube IoT & BLE",
    image: "smart-cube-portfolio",
    description: "A low-power Nordic-based BLE design with interconnected boards and flex sections in a 17 mm form factor.",
    skills: "Multi-board layout · Flex PCB · Mechanical integration",
  },
  {
    title: "ESP32 RGB Array",
    image: "esp32-rgb-array",
    description: "An addressable RGB LED grid driven by an ESP32-C3, with battery and USB-C power options and USB-C programming.",
    skills: "ESP32-C3 · Addressable LEDs · Power management",
  },
  {
    title: "ESP32 Zigbee industrial controller",
    image: "esp32-zigbee",
    description: "An industrial ESP32 and Zigbee board designed with electrical noise and EMC requirements in mind.",
    skills: "ESP32 · Zigbee · EMC design",
  },
  {
    title: "Wireless Access Point",
    image: "wireless-access-point",
    description: "A compact two-device design for sending signals and data in both directions, with RF and audio integrated into the system.",
    skills: "RF · Audio electronics · Compact PCB layout",
  },
  {
    title: "AIR780EG cellular modem board",
    image: "cellular-modem",
    description: "A cellular development board design that pairs the AIR780EG module with an MCP73831 LiPo charger.",
    skills: "Cellular IoT · Battery charging · PCB layout",
  },
  {
    title: "Compact USB joystick controller",
    image: "usb-joystick",
    description: "A compact PCB for a USB joystick interface, with a layout designed around the joystick connections.",
    skills: "USB · Input controls · PCB layout",
  },
  {
    title: "Capistor QX RP2040 carrier",
    image: "rp2040-carrier",
    description: "A carrier board design for the RP2040 Pico, with breakout connections and onboard power.",
    skills: "RP2040 · Carrier board · Power integration",
  },
];

export default function CVPage() {
  const tr=useCopy();
  const { personalInfo, experience, education, awards } = cvData;
  return (
    <div className="page-wrap cv-portfolio">
      <Seo title={tr("Shoaib Mustafa | Embedded Systems & PCB Designer")} url="/cv" description={tr("Selected hardware projects and experience in embedded systems, PCB design and product prototyping.")} image="/redesign/race-timing-board-angle.webp" />
      <header className="cv-hero">
        <div>
          <h1>{tr(personalInfo.name)}</h1>
          <p className="cv-role">{tr("Embedded Systems & PCB Designer")}</p>
          <p>{tr("I run Capistor Technologies in the UAE. I work with clients on PCB design, embedded electronics and the practical decisions that take an idea toward a working prototype.")}</p>
          <div className="actions">
            <Link className="button" to="/brief">{tr("Discuss your project")}</Link>
            <button className="button secondary" onClick={()=>window.print()}>{tr("Print or save CV")}</button>
          </div>
        </div>
        <img src="/cv_assets/my_picture.png" alt={tr("Shoaib Mustafa")} />
      </header>
      <nav className="cv-index" aria-label={tr("CV sections")}>
        <a href="#cv-projects">{tr("Projects")}</a>
        <a href="#cv-capabilities">{tr("Capabilities")}</a>
        <a href="#cv-experience">{tr("Experience")}</a>
        <a href="#cv-contact">{tr("Contact")}</a>
        <a href={personalInfo.linkedin} target="_blank" rel="noreferrer">{tr("LinkedIn ↗")}</a>
        <a href={personalInfo.github} target="_blank" rel="noreferrer">{tr("GitHub ↗")}</a>
      </nav>

      <section className="cv-section" id="cv-projects">
        <h2>{tr("Selected hardware projects")}</h2>
        <ProjectGallery projects={[
          ...projects,
          ...moreProjects.map((project) => ({
            ...project,
            image: `/cv_assets/${project.image}.webp`,
            alt: project.title,
          })),
        ]} />
        <div className="actions">
          <Link className="text-link" to="/work">{tr("Explore more of Capistor’s work")}</Link>
          <a className="text-link" href="https://www.fiverr.com/shoaibmustafa7" target="_blank" rel="noreferrer">{tr("View my Fiverr profile")}</a>
        </div>
      </section>

      <Capabilities />

      <section className="cv-section" id="cv-experience">
        <h2>{tr("Professional experience")}</h2>
        <div className="cv-experience">
          <article>
            <p className="cv-skills">{tr("Current · United Arab Emirates")}</p>
            <h3>{tr("Founder and Hardware Designer · Capistor Technologies")}</h3>
            <p>{tr("Scope hardware projects with clients, review designs before fabrication, and prepare PCB, enclosure and manufacturing deliverables according to each project’s requirements.")}</p>
          </article>
          {experience.map((role) => (
            <article key={role.id}>
              <p className="cv-skills">{tr(role.duration)} · {tr(role.location)}</p>
              <h3>{tr(role.title)} · {tr(role.company)}</h3>
              <p>{role.company === "Freelance" ? tr("Designed custom PCBs, firmware and enclosures for client projects, from early prototypes to documented handoffs.") : tr(role.description)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="cv-section cv-background">
        <div>
          <h2>{tr("Education")}</h2>
          <ul>{education.filter((entry) => entry.type === "Degree").map((entry) => <li key={entry.id}>{tr(entry.degree)} · {tr(entry.institution)}</li>)}</ul>
        </div>
        <div>
          <h2>{tr("Selected recognition")}</h2>
          <ul>{awards.slice(0, 3).map((award) => <li key={award.title}>{tr(award.title)} · {tr(award.issuer)}</li>)}</ul>
        </div>
      </section>

      <section className="cv-section cv-contact" id="cv-contact">
        <h2>{tr("Have a hardware project in mind?")}</h2>
        <Link className="button" to="/services">{tr("Explore Capistor services")}</Link>
        <a className="text-link" href="mailto:inquiry@capistortechnologies.com">{tr("Email Capistor")}</a>
      </section>
    </div>
  );
}
