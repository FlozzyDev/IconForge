export type Tool = "compare" | "edit" | "pan" | "keep" | "flatten" | "drop" | "name"

export const TOOLS: { id: Tool; label: string; key: string; how: string; icon: string }[] = [
  { id: "compare", label: "Compare", key: "V", how: "Drag the divider across the picture.", icon: "M9 2v14M6 6 3 9l3 3M12 6l3 3-3 3" },
  { id: "edit", label: "Edit points", key: "A", how: "Click a shape, then drag its points and handles. Delete removes the selected point, or the whole shape when no point is selected. Save when you are done.", icon: "M4 2.5l9.5 5.5-4.2 1.2L8 13.5z" },
  { id: "pan", label: "Move", key: "H", how: "Drag to move around. Scroll to zoom. Holding Space does the same with any tool.", icon: "M9 2v14M2 9h14M7 4l2-2 2 2M7 14l2 2 2-2M4 7 2 9l2 2M14 7l2 2-2 2" },
  { id: "keep", label: "Keep detail", key: "K", how: "Drag a box over lettering or a small feature that must survive.", icon: "M3 6V3h3M12 3h3v3M15 12v3h-3M6 15H3v-3M6 9l2 2 4-4" },
  { id: "flatten", label: "Smooth texture", key: "S", how: "Drag a box over fur, grain or shading that breaks into many small shapes. Faint patches inside it merge away.", icon: "M3 6V3h3M12 3h3v3M15 12v3h-3M6 15H3v-3M5.5 9.5c1.2-1.4 2.3-1.4 3.5 0s2.3 1.4 3.5 0" },
  { id: "drop", label: "Drop area", key: "D", how: "Click a patch to dissolve it into what surrounds it.", icon: "M9 2a7 7 0 1 0 0 14A7 7 0 0 0 9 2M6.5 6.5l5 5M11.5 6.5l-5 5" },
  { id: "name", label: "Name layer", key: "N", how: "Click a shape, then type its name.", icon: "M3 3h6l6 6-6 6-6-6zM6.5 6.5h.01" },
]
