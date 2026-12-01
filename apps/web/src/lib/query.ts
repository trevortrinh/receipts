import { QueryClient, queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { isActive } from "./format";

export const queryClient = new QueryClient({
	defaultOptions: { queries: { staleTime: 2_000, retry: 1 } },
});

/** One receipt, polled while it is being read. */
export const documentQuery = (id: string) =>
	queryOptions({
		queryKey: ["document", id],
		queryFn: () => api.getDocument(id),
		refetchInterval: (q) =>
			isActive(q.state.data?.latestRun?.status) ? 1500 : false,
	});
