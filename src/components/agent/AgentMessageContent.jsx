import { useMemo } from "react";

function renderInlineFormatting(text) {
  const tokens = String(text || "").split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((segment, index) => {
    if (segment.startsWith("**") && segment.endsWith("**") && segment.length > 4) {
      return <strong key={index}>{segment.slice(2, -2)}</strong>;
    }
    if (segment.startsWith("`") && segment.endsWith("`") && segment.length > 2) {
      return (
        <code key={index} className="ai-inline-code">
          {segment.slice(1, -1)}
        </code>
      );
    }
    return <span key={index}>{segment}</span>;
  });
}

function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length >= 2 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function isNumericCell(value) {
  const clean = String(value || "").replace(/\*\*/g, "").trim();
  return /^[+-]?(₱|PHP|\$)?[\d,]+(\.\d+)?%?$/.test(clean);
}

export default function AgentMessageContent({ text, compact = false, isStreaming = false }) {
  const blocks = useMemo(() => {
    const lines = String(text || "").split("\n");
    const result = [];
    let bulletItems = [];
    let orderedItems = [];

    const flushLists = () => {
      if (bulletItems.length > 0) {
        result.push({ type: "ul", items: bulletItems });
        bulletItems = [];
      }
      if (orderedItems.length > 0) {
        result.push({ type: "ol", items: orderedItems });
        orderedItems = [];
      }
    };

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) {
        flushLists();
        continue;
      }

      // Markdown pipe table detection
      if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        flushLists();
        const headers = splitTableRow(line);
        const rows = [];
        i += 2;
        while (i < lines.length && lines[i].trim().includes("|")) {
          const rowCells = splitTableRow(lines[i]);
          if (rowCells.length > 0) rows.push(rowCells);
          i += 1;
        }
        i -= 1;
        result.push({ type: "table", headers, rows });
        continue;
      }

      // Headings (## / ### / ####)
      const headingMatch = line.match(/^#{2,4}\s+(.+)$/);
      if (headingMatch) {
        flushLists();
        result.push({ type: "heading", text: headingMatch[1] });
        continue;
      }

      // Unordered bullets
      const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
      if (bulletMatch) {
        if (orderedItems.length > 0) {
          result.push({ type: "ol", items: orderedItems });
          orderedItems = [];
        }
        bulletItems.push(bulletMatch[1]);
        continue;
      }

      // Ordered list
      const orderedMatch = line.match(/^\d+\.\s+(.+)$/);
      if (orderedMatch) {
        if (bulletItems.length > 0) {
          result.push({ type: "ul", items: bulletItems });
          bulletItems = [];
        }
        orderedItems.push(orderedMatch[1]);
        continue;
      }

      flushLists();
      result.push({ type: "p", text: line });
    }

    flushLists();
    return result;
  }, [text]);

  return (
    <div className={compact ? "ai-dock-formatted" : "agent-msg-formatted"}>
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          return (
            <h4 key={idx} className="ai-md-heading">
              {renderInlineFormatting(block.text)}
            </h4>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={idx}>
              {block.items.map((item, i) => (
                <li key={i}>{renderInlineFormatting(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={idx} className="ai-md-ol">
              {block.items.map((item, i) => (
                <li key={i}>{renderInlineFormatting(item)}</li>
              ))}
            </ol>
          );
        }
        if (block.type === "table") {
          return (
            <div key={idx} className="ai-md-table-wrap">
              <table className="ai-md-table">
                <thead>
                  <tr>
                    {block.headers.map((head, hIdx) => (
                      <th key={hIdx}>{renderInlineFormatting(head)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {block.headers.map((_, cIdx) => {
                        const cellVal = row[cIdx] ?? "";
                        return (
                          <td key={cIdx} className={isNumericCell(cellVal) ? "is-num" : ""}>
                            {renderInlineFormatting(cellVal)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatting(block.text)}</p>;
      })}
      {isStreaming && <span className="ai-stream-cursor" aria-hidden="true" />}
    </div>
  );
}
