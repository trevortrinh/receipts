import type { Box, GroundedField } from "@receipts/schemas";
import { Maximize, Minus, Plus } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import {
	type FieldMap,
	GROUNDED_ORDER,
	ITEM_ROW_ATTR,
	type ItemMap,
	itemDomId,
	setItemFocus,
	useItemFocus,
} from "@/lib/fields";
import { useShortcuts } from "@/lib/shortcuts";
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
	/** Drawn over the photo, inside its frame, e.g. while it is being read. */
	overlay?: ReactNode;
	/** Shared with the list preview's photo, so one grows into the other. */
	transitionName?: string;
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
	overlay,
	transitionName,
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
	useShortcuts({ "+": zoomIn, "=": zoomIn, "-": zoomOut, "0": fit });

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

	const activeItem = focused ? items[focused.rowId] : undefined;
	const tag: { label: string; box: Box } | null =
		active && fields[active].box
			? { label: fields[active].label, box: fields[active].box }
			: activeItem?.box
				? { label: activeItem.label, box: activeItem.box }
				: null;
	const anyActive = tag !== null;
	const hasBoxes =
		GROUNDED_ORDER.some((n) => fields[n].box) ||
		Object.values(items).some((i) => i.box);

	return (
		<section aria-label="Receipt photo" className="flex flex-col gap-2.5">
			<div className="rounded-lg bg-muted p-3 sm:p-4">
				{/* Below md the photo stacks above the form, so cap its height and let
				    the frame shrink to it: the zoom stage must match the frame. */}
				<div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-md border bg-card md:w-full">
					<div
						ref={viewportRef}
						className={cn(
							"select-none touch-pan-y",
							!atMin &&
								"cursor-grab touch-none data-[panning=true]:cursor-grabbing",
						)}
					>
						<div ref={stageRef} className="relative origin-top-left">
							<img
								src={src}
								alt={alt}
								draggable={false}
								style={{ viewTransitionName: transitionName }}
								className="block h-auto max-h-[45svh] w-auto max-w-full sm:max-h-[55svh] md:max-h-none md:w-full"
							/>
							{/* biome-ignore lint/a11y/useSemanticElements: an SVG cannot be a fieldset */}
							<svg
								viewBox="0 0 1 1"
								preserveAspectRatio="none"
								className="absolute inset-0 size-full"
								role="group"
								aria-label="Fields found on the receipt"
							>
								{Object.values(items).map((item) =>
									item.box ? (
										<BoxRect
											key={item.rowId}
											box={item.box}
											label={`Edit item ${item.label}`}
											on={focused?.rowId === item.rowId}
											dim={anyActive}
											onEnter={() =>
												setItemFocus({ rowId: item.rowId, from: "box" })
											}
											onLeave={() => setItemFocus(null)}
											onPick={() => pickItem(item.rowId)}
										/>
									) : null,
								)}
								{GROUNDED_ORDER.map((name) => {
									const f = fields[name];
									return f.box ? (
										<BoxRect
											key={name}
											box={f.box}
											label={`Edit ${f.label}`}
											on={active === name}
											dim={anyActive}
											onEnter={() => onActive(name)}
											onLeave={() => onActive(null)}
											onPick={() => onPick(name)}
										/>
									) : null;
								})}
							</svg>
							{tag && <BoxTag {...tag} />}
						</div>
					</div>
					{overlay}
				</div>
			</div>
			<div className="flex items-start justify-between gap-3">
				{hasBoxes && (
					<p className="text-[13px] text-faint">
						<span className="pointer-coarse:hidden">
							Hover a field to see where it was read. Click a box to edit that
							field.
						</span>
						<span className="hidden pointer-coarse:inline">
							Tap a field to see where it was read. Tap a box to edit that
							field.
						</span>
					</p>
				)}
				<div role="toolbar" aria-label="Zoom" className="ml-auto flex gap-1.5">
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
		</section>
	);
}

// Boxes are pointer shortcuts to fields that keyboard users reach in the
// form, so they stay out of the tab order.
function BoxRect({
	box: [x0, y0, x1, y1],
	label,
	on,
	dim,
	onEnter,
	onLeave,
	onPick,
}: {
	box: Box;
	label: string;
	on: boolean;
	dim: boolean;
	onEnter: () => void;
	onLeave: () => void;
	onPick: () => void;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: SVG has no button element
		<g
			role="button"
			tabIndex={-1}
			aria-label={label}
			className="cursor-pointer outline-none"
			onMouseEnter={onEnter}
			onMouseLeave={onLeave}
			onClick={onPick}
		>
			<rect
				x={x0}
				y={y0}
				width={x1 - x0}
				height={y1 - y0}
				fill="var(--color-highlight)"
				fillOpacity={on ? 0.12 : 0.03}
				stroke="var(--color-highlight)"
				strokeOpacity={on ? 1 : dim ? 0.15 : 0.35}
				strokeWidth={on ? 2 : 1}
				vectorEffect="non-scaling-stroke"
				className={cn(
					"transition-[fill-opacity,stroke-opacity] duration-(--duration-fast) ease-out",
					on && "duration-0",
				)}
			/>
		</g>
	);
}

/** The field's name above its box, kept at screen size whatever the zoom. */
function BoxTag({ label, box: [x0, y0, , y1] }: { label: string; box: Box }) {
	const below = y0 < 0.06;
	return (
		<div
			aria-hidden
			className="pointer-events-none absolute size-0 origin-top-left"
			style={{
				left: `${x0 * 100}%`,
				top: `${(below ? y1 : y0) * 100}%`,
				transform: "scale(calc(1 / var(--zoom, 1)))",
			}}
		>
			<span
				className={cn(
					"absolute -left-0.5 rounded-md bg-highlight px-2 py-0.5 text-xs font-medium whitespace-nowrap text-primary-foreground",
					below ? "top-1" : "bottom-1",
				)}
			>
				{label}
			</span>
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
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			title={label}
			aria-label={label}
			disabled={disabled}
			onClick={onClick}
			className="inline-flex size-[34px] items-center justify-center rounded-md border bg-background/90 text-muted-foreground shadow-xs backdrop-blur-sm transition-[color,background-color,transform] duration-(--duration-fast) ease-out hover:bg-accent hover:text-foreground active:not-disabled:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 pointer-coarse:size-tap [&_svg]:size-4"
		>
			{children}
		</button>
	);
}
