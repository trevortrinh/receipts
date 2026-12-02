import { useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * The receipt photo at list size. The box is fixed so rows never shift while
 * images load, and the printed-lines placeholder shows until one does.
 */
export function ReceiptThumb({
	id,
	className,
}: {
	id: string;
	className?: string;
}) {
	const [failed, setFailed] = useState(false);
	return (
		<span
			aria-hidden
			className={cn(
				"relative flex h-[34px] w-[26px] shrink-0 flex-col gap-[3px] overflow-hidden rounded-[4px] border bg-card px-1 py-[5px]",
				className,
			)}
		>
			<i className="block h-0.5 w-[70%] rounded-[1px] bg-input" />
			<i className="block h-0.5 rounded-[1px] bg-input" />
			<i className="block h-0.5 w-[80%] rounded-[1px] bg-input" />
			<i className="block h-0.5 rounded-[1px] bg-input" />
			<i className="block h-0.5 w-1/2 rounded-[1px] bg-input" />
			{!failed && (
				<img
					src={api.thumbUrl(id, 96)}
					alt=""
					loading="lazy"
					decoding="async"
					onError={() => setFailed(true)}
					className="absolute inset-0 size-full object-cover object-top"
				/>
			)}
		</span>
	);
}
