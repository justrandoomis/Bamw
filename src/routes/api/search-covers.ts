import { createFileRoute } from "@tanstack/react-router";
import { serveCovers } from "@/lib/search/cover-index.server";

export const Route = createFileRoute("/api/search-covers")({
  server: { handlers: { GET: ({ request }) => serveCovers(request) } },
});
