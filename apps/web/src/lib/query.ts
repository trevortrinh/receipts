import { focusManager, QueryClient, queryOptions } from "@tanstack/react-query";
import { ApiError, api } from "./api";
import { isActive } from "./format";

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 2_000,
			// A 4xx answers the same way the second time.
			retry: (failures, error) =>
				failures < 1 &&
				!(
					error instanceof ApiError &&
					error.status >= 400 &&
					error.status < 500
				),
		},
	},
});

// The default listens for visibilitychange only, which never fires when
// another window beside this one had focus.
focusManager.setEventListener((handleFocus) => {
	const onChange = () => handleFocus();
	for (const event of ["focus", "visibilitychange"])
		window.addEventListener(event, onChange);
	return () => {
		for (const event of ["focus", "visibilitychange"])
			window.removeEventListener(event, onChange);
	};
});

/** One receipt, polled while it is being read. */
export const documentQuery = (id: string) =>
	queryOptions({
		queryKey: ["document", id],
		queryFn: () => api.getDocument(id),
		refetchInterval: (q) =>
			isActive(q.state.data?.latestRun?.status) ? 1500 : false,
	});
