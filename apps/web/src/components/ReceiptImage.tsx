import type { GroundedField } from "@receipts/schemas";
import { type FieldMap, GROUNDED_ORDER } from "../lib/fields";

type Props = {
	src: string;
	alt: string;
	fields: FieldMap;
	active: GroundedField | null;
	onActive: (name: GroundedField | null) => void;
	onPick: (name: GroundedField) => void;
};

/** Boxes are fractions of the image, so a 0..1 viewBox needs no pixel math. */
export function ReceiptImage({
	src,
	alt,
	fields,
	active,
	onActive,
	onPick,
}: Props) {
	return (
		<div className="relative overflow-hidden rounded-sm border border-rule bg-surface">
			<img src={src} alt={alt} className="block w-full" />
			<svg
				viewBox="0 0 1 1"
				preserveAspectRatio="none"
				className="absolute inset-0 size-full"
				aria-label="Fields found on the receipt"
			>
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
								fill="var(--color-mark)"
								fillOpacity={on ? 0.3 : 0.1}
								stroke="var(--color-mark)"
								strokeOpacity={active && !on ? 0.4 : 1}
								strokeWidth={on ? 2.5 : 1.5}
								vectorEffect="non-scaling-stroke"
							/>
						</g>
					);
				})}
			</svg>
		</div>
	);
}
