import type { Box, GroundedField } from "@receipts/schemas";
import { Maximize, Minus, Plus } from "lucide-react";
import { useEffect, useRef } from "react";
import {
	type FieldMap,
	GROUNDED_ORDER,
	ITEM_ROW_ATTR,
	type ItemMap,
	itemDomId,
	setItemFocus,
	useItemFocus,
} from "@/lib/fields";
import { cn } from "@/lib/utils";
import { useZoomPan } from "./useZoomPan";

type Props = {
	src: string;
	alt: string;
	fields: FieldMap;
	items: ItemMap;
	active: GroundedField | null;
	onActive: (name: GroundedField | null) => void;
	onPick: (name: GroundedField) => void;
};

const FIELD_ID_PREFIX = "field-";

export function ReceiptImage({
	src,
	alt,
	fields,
	items,
	active,
	onActive,
	onPick,
}: Props) {
	const {
		viewportRef,
		stageRef,
		atMin,
		atMax,
		zoomIn,
		zoomOut,
		fit,
		panToBox,
	} = useZoomPan();
	const focused = useItemFocus();

	// Focus, unlike hover, means the user is working on that value, so bring
	// its box into view. The latest maps are read through a ref so the
	// listener is added once.
	const latest = useRef({ fields, items });
	latest.current = { fields, items };
	useEffect(() => {
		const onFocusIn = (e: FocusEvent) => {
			const el = e.target instanceof HTMLElement ? e.target : null;
			if (!el) return;
			let box: Box | null = null;
			if (el.id.startsWith(FIELD_ID_PREFIX)) {
				const name = el.id.slice(FIELD_ID_PREFIX.length) as GroundedField;
				box = latest.current.fields[name]?.box ?? null;
			} else {
				const rowId = el
					.closest(`[${ITEM_ROW_ATTR}]`)
					?.getAttribute(ITEM_ROW_ATTR);
				box = rowId ? (latest.current.items[rowId]?.box ?? null) : null;
			}
			if (box) panToBox(box);
		};
		document.addEventListener("focusin", onFocusIn);
		return () => document.removeEventListener("focusin", onFocusIn);
	}, [panToBox]);

	function pickItem(rowId: string) {
		setItemFocus({ rowId, from: "box" });
		requestAnimationFrame(() =>
			document
				.getElementById(itemDomId(rowId))
				?.querySelector("input")
				?.focus(),
		);
	}

	return (
		<div className="relative overflow-hidden rounded-lg border bg-card">
			<div
				ref={viewportRef}
				className={cn(
					"select-none touch-pan-y",
					!atMin &&
						"cursor-grab touch-none data-[panning=true]:cursor-grabbing",
				)}
			>
				<div
					ref={stageRef}
					className="relative origin-top-left will-change-transform"
				>
					<img src={src} alt={alt} draggable={false} className="block w-full" />
					<svg
						viewBox="0 0 1 1"
						preserveAspectRatio="none"
						className="absolute inset-0 size-full"
						aria-label="Fields found on the receipt"
					>
						{Object.values(items).map((item) => {
							if (!item.box) return null;
							const [x0, y0, x1, y1] = item.box;
							const on = focused?.rowId === item.rowId;
							return (
								// biome-ignore lint/a11y/useSemanticElements: SVG has no button element
								<g
									key={item.rowId}
									role="button"
									tabIndex={-1}
									aria-label={`Edit item ${item.label}`}
									className="cursor-pointer outline-none"
									onMouseEnter={() =>
										setItemFocus({ rowId: item.rowId, from: "box" })
									}
									onMouseLeave={() => setItemFocus(null)}
									onFocus={() =>
										setItemFocus({ rowId: item.rowId, from: "box" })
									}
									onBlur={() => setItemFocus(null)}
									onClick={() => pickItem(item.rowId)}
								>
									<title>{item.label}</title>
									<rect
										x={x0}
										y={y0}
										width={x1 - x0}
										height={y1 - y0}
										fill="var(--color-highlight)"
										fillOpacity={on ? 0.16 : 0}
										stroke="var(--color-highlight)"
										strokeOpacity={on ? 1 : 0.3}
										strokeWidth={on ? 2 : 1}
										vectorEffect="non-scaling-stroke"
										className="transition-[fill-opacity,stroke-opacity] duration-(--duration-fast) ease-out"
									/>
								</g>
							);
						})}
						{GROUNDED_ORDER.map((name) => {
							const f = fields[name];
							if (!f.box) return null;
							const [x0, y0, x1, y1] = f.box;
							const on = active === name;
							return (
								// biome-ignore lint/a11y/useSemanticElements: SVG has no button element
								<g
									key={name}
									role="button"
									tabIndex={0}
									aria-label={`Edit ${f.label}`}
									className="cursor-pointer"
									onMouseEnter={() => onActive(name)}
									onMouseLeave={() => onActive(null)}
									onFocus={() => onActive(name)}
									onBlur={() => onActive(null)}
									onClick={() => onPick(name)}
									onKeyDown={(e) => {
										if (e.key === "Enter" || e.key === " ") {
											e.preventDefault();
											onPick(name);
										}
									}}
								>
									<title>{f.label}</title>
									<rect
										x={x0}
										y={y0}
										width={x1 - x0}
										height={y1 - y0}
										fill="var(--color-highlight)"
										fillOpacity={on ? 0.16 : 0}
										stroke="var(--color-highlight)"
										strokeOpacity={on ? 1 : 0.3}
										strokeWidth={on ? 2 : 1}
										vectorEffect="non-scaling-stroke"
										className="transition-[fill-opacity,stroke-opacity] duration-(--duration-fast) ease-out"
									/>
								</g>
							);
						})}
					</svg>
				</div>
			</div>
			<div
				role="toolbar"
				aria-label="Zoom"
				className="absolute right-2 bottom-2 flex items-center gap-0.5 rounded-md border bg-card/85 p-0.5 opacity-70 shadow-xs backdrop-blur transition-opacity hover:opacity-100 focus-within:opacity-100"
			>
				<ZoomButton label="Zoom out" disabled={atMin} onClick={zoomOut}>
					<Minus />
				</ZoomButton>
				<ZoomButton label="Fit to width" disabled={atMin} onClick={fit}>
					<Maximize />
				</ZoomButton>
				<ZoomButton label="Zoom in" disabled={atMax} onClick={zoomIn}>
					<Plus />
				</ZoomButton>
			</div>
		</div>
	);
}

function ZoomButton({
	label,
	disabled,
	onClick,
	children,
}: {
	label: string;
	disabled: boolean;
	onClick: () => void;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			title={label}
			aria-label={label}
			disabled={disabled}
			onClick={onClick}
			onDoubleClick={(e) => e.stopPropagation()}
			className="inline-flex size-7 items-center justify-center rounded-sm text-muted-foreground transition-[color,background-color,transform] duration-(--duration-fast) ease-out hover:bg-accent hover:text-foreground active:not-disabled:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4"
		>
			{children}
		</button>
	);
}
