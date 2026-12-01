export function formatAccountType(value = "vendor") {
  if (value === "league_team") return "League / Team";
  return (value || "vendor").split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}
