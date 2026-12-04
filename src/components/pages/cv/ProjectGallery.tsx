import { useRef, useState } from "react";

type Project = {
  title: string;
  image: string;
  alt: string;
  description: string;
  skills: string;
};

const stories: Record<string, { category: string; focus: string; evidence: string; extra?: { src: string; caption: string } }> = {
  "ESP32 thermal controller": {
    category: "Control systems",
    focus: "Bring thermistor inputs and fan control together on the Peltier driver. This revision considers EMC at the board-design stage.",
    evidence: "Angled render of the revised board. Lab validation remains pending.",
  },
  "Race timing electronics": {
    category: "Connected devices",
    focus: "Fit RF circuitry and wired interfaces onto a timing board while keeping the edge connectors accessible.",
    evidence: "Original 4K angled render showing the populated board and its edge connectors.",
    extra: { src: "/redesign/race-timing-board.webp", caption: "Top-down view of the race timing PCB" },
  },
  "Restaurant call pager": {
    category: "Product prototypes",
    focus: "Design the electronics and enclosure as a single tabletop assembly.",
    evidence: "The exploded view shows the board inside the enclosure. The additional image shows the board front.",
    extra: { src: "/product_images/pager/pcb_view_front.jpeg", caption: "Front view of the pager PCB" },
  },
  "Incubator controller PCB": {
    category: "Control systems",
    focus: "My contribution was the dedicated control PCB for a client’s incubator project.",
    evidence: "Board image from the project.",
  },
  "Basketball shot timer": {
    category: "Product prototypes",
    focus: "Fit battery power and the display, sound and button interfaces onto a compact circular controller.",
    evidence: "ATmega328P board render. The design is still in development.",
  },
  "Pomodoro timer electronics": {
    category: "Product prototypes",
    focus: "Develop a dedicated PCB for a freelance embedded timer project.",
    evidence: "Photo of the timer circuit board.",
  },
  "GPS tracking prototype": {
    category: "Connected devices",
    focus: "I contributed to prototype development as part of the FAMBZZHH lab team.",
    evidence: "Photo of the team’s tracking prototype.",
  },
  "STM32 scanning projector": {
    category: "Control systems",
    focus: "Use STM32 timing and galvo control to project test patterns.",
    evidence: "Award photo from the COMSATS final-year project exhibition, where the project placed first.",
  },
  "Digiwatch M1 smartwatch": {
    category: "Product prototypes",
    focus: "Fit the ESP32-S3, display, tactile controls and rechargeable battery into a compact wearable enclosure.",
    evidence: "Exploded render showing the enclosure, display and circuit board.",
  },
  "Smart Cube IoT & BLE": {
    category: "PCB integration",
    focus: "Fit multiple interconnected boards into a 17 mm form factor while designing for low-power BLE operation.",
    evidence: "Angled render of one board in the multi-PCB assembly.",
  },
  "ESP32 RGB Array": {
    category: "Control systems",
    focus: "Combine individually addressable LEDs, an ESP32-C3, USB-C programming and battery power management on one board.",
    evidence: "Angled render showing the LED grid, controls and USB-C connector.",
  },
  "ESP32 Zigbee industrial controller": {
    category: "Connected devices",
    focus: "Translate the client’s requirements into component choices and a layout that accounts for noise and EMC. The design work included simulation and review of applicable requirements.",
    evidence: "Populated board render. EMC was a design objective.",
  },
  "Wireless Access Point": {
    category: "Connected devices",
    focus: "Fit bidirectional RF and audio signal paths into a small two-device system with a companion dongle.",
    evidence: "Angled render of the slim USB board used in the system.",
  },
  "AIR780EG cellular modem board": {
    category: "Connected devices",
    focus: "Pair a cellular module with LiPo charging on a development board.",
    evidence: "Board render showing the module and supporting circuitry.",
  },
  "Compact USB joystick controller": {
    category: "PCB integration",
    focus: "Fit the USB interface and joystick connections onto a compact controller board.",
    evidence: "Front PCB view. The repository includes back views and a schematic.",
  },
  "Capistor QX RP2040 carrier": {
    category: "PCB integration",
    focus: "Expose connections and integrate onboard power for an RP2040 Pico carrier.",
    evidence: "Carrier render and downloadable project files.",
  },
};

const categories = ["All projects", "Control systems", "Connected devices", "Product prototypes", "PCB integration"];

export default function ProjectGallery({ projects }: { projects: Project[] }) {
  const [category, setCategory] = useState("All projects");
  const [selected, setSelected] = useState<Project | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const visible = projects.filter((project) => category === "All projects" || stories[project.title]?.category === category);
  const story = selected && stories[selected.title];

  function openProject(project: Project) {
    setSelected(project);
    dialog.current?.showModal();
  }

  return (
    <>
      <div className="cv-filters" aria-label="Filter hardware projects">
        {categories.map((name) => (
          <button type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>
        ))}
      </div>
      <p className="cv-skills" role="status">{visible.length} {visible.length === 1 ? "project" : "projects"}</p>
      <div className="cv-project-grid">
        {visible.map((project) => (
          <article key={project.title} className="cv-project">
            <button type="button" className="cv-project-image" aria-label={`Explore ${project.title}`} onClick={() => openProject(project)}>
              <img src={project.image} alt={project.alt} loading="lazy" />
            </button>
            <div className="cv-project-body">
              <p className="cv-skills">{stories[project.title]?.category}</p>
              <h3>{project.title}</h3>
              <p>{project.description}</p>
              <button className="text-link cv-project-action" type="button" onClick={() => openProject(project)}>Explore project <span aria-hidden="true">↗</span></button>
            </div>
          </article>
        ))}
      </div>
      <dialog className="cv-project-dialog" ref={dialog} aria-label={selected?.title || "Project details"} onClose={() => setSelected(null)}>
        <form method="dialog" className="cv-dialog-toolbar"><button className="small-button" autoFocus>Close</button></form>
        {selected && story && (
          <div className="cv-dialog-body">
            <p className="cv-skills">{story.category}</p>
            <h2>{selected.title}</h2>
            <figure>
              <a href={selected.image} target="_blank" rel="noreferrer"><img src={selected.image} alt={selected.alt} /></a>
              <figcaption>{story.evidence}</figcaption>
            </figure>
            <h3>Design focus</h3>
            <p>{story.focus}</p>
            <div className="cv-tool-list">{selected.skills.split(" · ").map((tool) => <span key={tool}>{tool}</span>)}</div>
            {story.extra && <figure><img src={story.extra.src} alt={story.extra.caption} loading="lazy" /><figcaption>{story.extra.caption}</figcaption></figure>}
          </div>
        )}
      </dialog>
    </>
  );
}
