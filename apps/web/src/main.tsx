// First, so it runs before any module builds a schema.
import "./lib/zod";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { MotionProvider } from "./lib/motion";
import { queryClient } from "./lib/query";
import { router } from "./router";

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

createRoot(root).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<MotionProvider>
				<RouterProvider router={router} />
			</MotionProvider>
		</QueryClientProvider>
	</StrictMode>,
);
