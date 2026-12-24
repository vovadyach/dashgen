import { useState, type ReactNode } from "react";

type Tab = { id: string; label: string; content: ReactNode };

function Tabs({ tabs }: { tabs: Tab[] }) {
  const [activeId, setActiveId] = useState(tabs[0]?.id);
  const active = tabs.find((t) => t.id === activeId);

  return (
    <div>
      <div role="tablist" aria-label="Request details">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t.id === activeId}
            aria-controls={`panel-${t.id}`}
            onClick={() => {
              setActiveId(t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {active && (
        <div
          role="tabpanel"
          id={`panel-${active.id}`}
          aria-labelledby={`tab-${active.id}`}
        >
          {active.content}
        </div>
      )}
    </div>
  );
}

const TABS: Tab[] = [
  {
    id: "details",
    label: "Details",
    content: <p>Bank statements Q3 · assigned to Ana · due Dec 15</p>,
  },
  {
    id: "files",
    label: "Files",
    content: (
      <ul>
        <li>statements-q3.pdf</li>
        <li>reconciliation.xlsx</li>
      </ul>
    ),
  },
  { id: "comments", label: "Comments", content: <p>No comments yet.</p> },
];

export default function App() {
  return <Tabs tabs={TABS} />;
}
