// Where the e2e tests' own servers listen, so `make dev`'s backend (:3000) and
// page (:5173) can keep running beside them. Playwright starts both
// (playwright.config.ts), and Vite's e2e mode sends the page's /api to the
// backend here (frontend/vite.config.ts).
export const BACKEND_PORT = 3100;
export const PAGE_PORT = 4174;

// The header the e2e backend takes a visitor's IP from, as the real one takes
// CloudFront's on AWS (ADR-0003). Each test sends its own IP in it, so each
// gets the rate limit's 10 questions a minute to itself (fixtures.ts).
export const VIEWER_IP_HEADER = "x-e2e-viewer-ip";
