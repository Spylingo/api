/** A file name from a letter, safe to use inside our storage: no directories, no leading dots, no odd characters. */
export const safeName = (name: string): string => {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
  return base.replace(/[^\w.\- ]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "file";
};
