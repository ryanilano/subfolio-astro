/** English labels, by the keys of upstream's language file (SPEC-theme-api §5.1). */
const STRINGS = {
  kind: "Kind",
  lastmodified: "Last Modified",
  size: "Size",
  comment: "Comment",
  downloadfile: "Download File",
  downloadzip: "Download Zip",
  viewsite: "View Site",
  seealso: "See Also",
  filename: "Filename",
  date: "Date",
  emptyfolder: "No items in this directory.",
  indexof: "Index of",
  updated_since: "Updated since",
  last_week: "Last week",
  last_month: "Last month",
  my_last_visit: "My last visit",
  collapseheader: "Collapse Header",
};

export const t = (key: keyof typeof STRINGS): string => STRINGS[key];
