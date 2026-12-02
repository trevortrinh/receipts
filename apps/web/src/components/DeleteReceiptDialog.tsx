import type { DocumentSummaryDto } from "@receipts/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";

/**
 * Confirms, then deletes a receipt with its photo. The list drops it at once;
 * the caller decides where to go next in `onDeleted`.
 */
export function DeleteReceiptDialog({
	id,
	title,
	open,
	onOpenChange,
	onDeleted,
}: {
	id: string;
	title: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onDeleted?: () => void;
}) {
	const queryClient = useQueryClient();
	const remove = useMutation({
		mutationFn: () => api.deleteDocument(id),
		onSuccess: () => {
			queryClient.setQueryData<DocumentSummaryDto[]>(["documents"], (list) =>
				list?.filter((d) => d.id !== id),
			);
			// A component still showing this receipt can render once more before
			// it moves on, and a query with no cache entry fetches again, which
			// 404s. Turn fetching off for this id before dropping the entry.
			queryClient.setQueryDefaults(["document", id], { enabled: false });
			queryClient.removeQueries({ queryKey: ["document", id] });
			queryClient.invalidateQueries({ queryKey: ["documents"] });
			queryClient.invalidateQueries({ queryKey: ["report"] });
			queryClient.invalidateQueries({ queryKey: ["insights"] });
			onOpenChange(false);
			onDeleted?.();
			toast(`Deleted ${title}`);
		},
		onError: (e) => toast(`Could not delete: ${e.message}`, "error"),
	});

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!remove.isPending) onOpenChange(next);
			}}
		>
			<DialogContent className="max-w-md">
				<DialogTitle>Delete this receipt?</DialogTitle>
				<DialogDescription>
					{title}, its photo and everything read from it will be removed. It
					stops counting toward your write-offs. This can't be undone.
				</DialogDescription>
				<div className="flex justify-end gap-2">
					<Button
						variant="outline"
						disabled={remove.isPending}
						onClick={() => onOpenChange(false)}
					>
						Cancel
					</Button>
					<Button
						variant="destructive"
						disabled={remove.isPending}
						onClick={() => remove.mutate()}
					>
						{remove.isPending ? "Deleting..." : "Delete receipt"}
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
