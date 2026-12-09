import { useEffect, useRef, useState } from "react";

export default function SlashCommandMenu({
  open,
  items,
  categories = [],
  onSelect,
  onClose,
  compact = false,
}) {
  const [activeCategory, setActiveCategory] = useState("All");
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        onClose?.();
      }
    };
    const handleEsc = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (categories.length > 0 && !categories.includes(activeCategory)) {
      setActiveCategory("All");
    }
  }, [categories, activeCategory]);

  if (!open) return null;

  const filteredItems =
    activeCategory === "All"
      ? items
      : items.filter((item) => item.category === activeCategory);

  return (
    <div
      ref={containerRef}
      className={`ai-slash-menu ${compact ? "is-compact" : ""}`}
      role="menu"
      aria-label="Quick actions"
    >
      <div className="ai-slash-header">
        <span>Quick Actions</span>
        <button
          type="button"
          className="ai-slash-close-btn"
          onClick={onClose}
          aria-label="Close quick actions"
        >
          Close
        </button>
      </div>

      {!compact && categories.length > 1 && (
        <div className="ai-slash-tabs" role="tablist" aria-label="Action categories">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={activeCategory === cat}
              className={`ai-slash-tab ${activeCategory === cat ? "active" : ""}`}
              onClick={() => setActiveCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      <div className="ai-slash-list">
        {filteredItems.length === 0 ? (
          <div className="ai-slash-empty">No quick actions available for this category.</div>
        ) : (
          filteredItems.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="ai-slash-item"
              onClick={() => onSelect(item)}
            >
              <div className="ai-slash-item-top">
                <strong>{item.title}</strong>
                <span className="ai-slash-mode">
                  {item.mode === "prefill" ? "Draft" : "Run"}
                </span>
              </div>
              {!compact && <span className="ai-slash-desc">{item.description}</span>}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
