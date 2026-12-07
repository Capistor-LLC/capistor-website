import {useCopy} from "../../../i18n/locale";
const capabilities = [
  {
    title: "PCB design and review",
    description: "Turn a brief into a schematic and board layout, or review an existing design before committing to fabrication.",
    work: ["Component selection, placement and routing", "Footprint, connector and enclosure clearance checks", "Electrical and design rule checks with prioritised findings"],
    tools: "KiCad · Altium · EasyEDA",
  },
  {
    title: "Embedded firmware",
    description: "Develop firmware around the board’s inputs, outputs and timing requirements.",
    work: ["Sensor acquisition and peripheral control", "Timers, PWM and real-time signal generation", "Board bring-up and firmware debugging"],
    tools: "STM32 · ESP32 · AVR · Embedded C/C++ · STM32CubeIDE",
  },
  {
    title: "Interfaces and connected devices",
    description: "Connect boards to peripherals, other controllers and applications, and check communication during bring-up.",
    work: ["Displays, buttons and sensor interfaces", "Wired serial communication and Modbus integration", "Wireless control and device telemetry"],
    tools: "UART · SPI · I²C · Modbus · Wi‑Fi · Bluetooth · MQTT",
  },
  {
    title: "Enclosures and printable prototypes",
    description: "Design around the physical board, from connector access to how the product goes together.",
    work: ["Board mounts, fasteners and interface cut-outs", "Prototype fit checks and assembly planning", "Editable CAD, print exports and exploded views"],
    tools: "3D CAD · FDM print preparation · Blender renders",
  },
  {
    title: "Fabrication and assembly handoff",
    description: "Prepare a versioned package for the selected board fabricator and assembler. Supplier coordination can be included in the scope.",
    work: ["Gerber and drill outputs with board outline and fabrication notes", "Bills of materials and assembly placement files where applicable", "Review of supplier requirements and release checks before ordering"],
    tools: "PCB fabrication · PCBA handoff · Gerber review · BOM",
  },
  {
    title: "Prototyping and validation",
    description: "Bring up early hardware and use agreed tests to decide what needs changing before another build.",
    work: ["Power, I/O and interface checks", "Functional checks for sensing, timing and control", "Documented findings and revisions for the next build"],
    tools: "Bench testing · Functional test plans · Revision tracking",
  },
];

export default function Capabilities() {
  const tr=useCopy();
  return (
    <section className="cv-section cv-capabilities" id="cv-capabilities" aria-labelledby="cv-capabilities-title">
      <h2 id="cv-capabilities-title">{tr("Engineering and manufacturing capabilities")}</h2>
      <p className="cv-capabilities-intro">
        {tr("From circuit design to prototype testing and production files. Each project’s scope sets the deliverables, tests and supplier responsibilities.")}
      </p>
      <div className="cv-capability-grid">
        {capabilities.map((capability) => (
          <article className="cv-capability" key={capability.title}>
            <h3>{tr(capability.title)}</h3>
            <p>{tr(capability.description)}</p>
            <ul>{capability.work.map((item) => <li key={item}>{tr(item)}</li>)}</ul>
            <div className="cv-tool-list" aria-label={tr("Relevant technologies")}>
              {capability.tools.split(" · ").map((tool) => <span key={tool}>{tr(tool)}</span>)}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
