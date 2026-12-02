import { z } from "zod";

// Zod probes for eval with Function("") as schemas are built, which a CSP
// without unsafe-eval reports as a violation even though Zod catches it.
z.config({ jitless: true });
