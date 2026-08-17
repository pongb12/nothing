import { useRef, useCallback, useState, useEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

interface VirtualizedGameGridProps {
  items: React.ReactNode[];
  overscan?: number;
  itemWidth?: number;
  gap?: number;
  rowHeight?: number;
}

export function VirtualizedGameGrid({
  items,
  overscan = 3,
  itemWidth = 200,
  gap = 12,
  rowHeight = 300,
}: VirtualizedGameGridProps): React.ReactElement {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState(1);

  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) {
        const cols = Math.max(1, Math.floor((width + gap) / (itemWidth + gap)));
        setColumns(cols);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [itemWidth, gap]);

  const rowCount = Math.ceil(items.length / columns);

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: useCallback(() => parentRef.current, []),
    estimateSize: useCallback(() => rowHeight, [rowHeight]),
    overscan,
  });

  return (
    <div
      ref={parentRef}
      className="game-grid game-grid--virtual"
      style={{
        height: "100%",
        overflowY: "auto",
        contain: "strict",
      }}
    >
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: "100%",
          position: "relative",
        }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const startIndex = virtualRow.index * columns;
          const rowItems: React.ReactNode[] = [];
          for (let i = 0; i < columns; i++) {
            const idx = startIndex + i;
            if (idx < items.length) {
              rowItems.push(items[idx]);
            }
          }
          return (
            <div
              key={virtualRow.key}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualRow.start}px)`,
                display: "grid",
                gridTemplateColumns: `repeat(${columns}, minmax(${itemWidth}px, 1fr))`,
                gap: `${gap}px`,
                paddingRight: "0",
              }}
            >
              {rowItems}
            </div>
          );
        })}
      </div>
    </div>
  );
}
