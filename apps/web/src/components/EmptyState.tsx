import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({
	icon: Icon,
	title,
	children,
	action,
}: {
	icon: LucideIcon;
	title: string;
	children: ReactNode;
	action?: ReactNode;
}) {
	return (
		<div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
			<div className="flex size-10 items-center justify-center rounded-full bg-muted">
				<Icon
					aria-hidden
					strokeWidth={1.5}
					className="size-5 text-muted-foreground"
				/>
			</div>
			<h2 className="text-[15px] font-semibold">{title}</h2>
			<p className="max-w-[40ch] text-sm text-muted-foreground">{children}</p>
			{action}
		</div>
	);
}
