import { useEffect, useState } from "react";

export type Bookmarks = ReturnType<typeof useBookmarks>;
export function useBookmarks() {
  const [marks, setMarks] = useState<string[]>([]);
  useEffect(() => {
    try {
      const a = JSON.parse(localStorage.getItem("oim:bookmarks") ?? "[]");
      if (Array.isArray(a) && a.length) setMarks(a);
    } catch {}
  }, []);
  function toggle(id: string) {
    const a = marks.includes(id)
      ? marks.filter((x) => x !== id)
      : [...marks, id];
    setMarks(a);
    try {
      localStorage.setItem("oim:bookmarks", JSON.stringify(a));
    } catch {}
  }
  return { marks, toggle };
}
