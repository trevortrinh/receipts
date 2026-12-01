import { createElement, useId } from "react";
import { LOGO_KEY } from "@/lib/brand";
import { type Grid, MARKS, maskId } from "@/lib/logo";

export function Logo({
	size = 24,
	grid = 24,
	className,
}: {
	size?: number;
	grid?: Grid;
	className?: string;
}) {
	const uid = useId().replace(/:/g, "");
	const mark = MARKS[LOGO_KEY];
	return (
		<svg
			width={size}
			height={size}
			viewBox={`0 0 ${grid} ${grid}`}
			aria-hidden="true"
			className={className}
		>
			{mark.kind === "stroke" ? (
				<g
					fill="none"
					stroke="currentColor"
					strokeWidth={mark.strokeWidth}
					strokeLinecap="round"
					strokeLinejoin="round"
				>
					{mark.paths[grid].map((d) => (
						<path key={d} d={d} />
					))}
				</g>
			) : (
				<>
					<defs>
						{mark.layers[grid].map((layer, i) => (
							<mask
								key={layer.d}
								id={maskId(uid, grid, i)}
								maskUnits="userSpaceOnUse"
								x={0}
								y={0}
								width={grid}
								height={grid}
							>
								<rect width={grid} height={grid} fill="#fff" />
								{layer.holes.map(([tag, attrs]) =>
									createElement(tag, { key: JSON.stringify(attrs), ...attrs }),
								)}
							</mask>
						))}
					</defs>
					{mark.layers[grid].map((layer, i) => (
						<path
							key={layer.d}
							d={layer.d}
							fill="currentColor"
							mask={`url(#${maskId(uid, grid, i)})`}
						/>
					))}
				</>
			)}
		</svg>
	);
}
