/**
 * Zachte kleurvlekken achter de tracker.
 * Bewust stilstaand en zonder blur-filter: vroeger waren dit drie bewegende, vervaagde vlakken,
 * en dat maakte oudere laptops (MacBook) traag. Een kleurverloop ziet er hetzelfde uit en kost niets.
 */
export default function Background() {
  return <div className="app-bg fixed inset-0 -z-10 pointer-events-none" />;
}
