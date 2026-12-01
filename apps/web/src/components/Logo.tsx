import type { CSSProperties } from "react";
import { LOGO_KEY } from "@/lib/brand";
import { type Facet, type Grid, MARKS, TONES } from "@/lib/logo";
import { cn } from "@/lib/utils";

/** Start times of the shaded facets, in order. The gaps shrink so the folds land as one motion. */
const FOLD_DELAYS_MS = [0, 40, 70, 90, 105];

export function Logo({
	size = 24,
	grid = 24,
	fold = false,
	className,
}: {
	size?: number;
	grid?: Grid;
	/** Shade the folds in once on mount. Only the header sets it. */
	fold?: boolean;
	className?: string;
}) {
	const facets: readonly Facet[] = MARKS[LOGO_KEY].facets[grid];
	const shaded = facets.filter(([, tone]) => tone !== 1);
	const delay = (f: Facet) =>
		FOLD_DELAYS_MS[Math.min(shaded.indexOf(f), FOLD_DELAYS_MS.length - 1)];
	return (
		<svg
			width={size}
			height={size}
			viewBox={`0 0 ${grid} ${grid}`}
			aria-hidden="true"
			className={cn(fold && "logo-fold", className)}
		>
			<g fill={TONES.light[1]}>
				{facets.map(([points]) => (
					<polygon key={points} points={points} />
				))}
			</g>
			{facets.map((f) => {
				const [points, tone] = f;
				const folds = tone !== 1;
				return (
					<polygon
						key={points}
						points={points}
						fill={TONES.light[tone]}
						className={folds ? "fold" : undefined}
						style={
							folds
								? ({ "--fold-delay": `${delay(f)}ms` } as CSSProperties)
								: undefined
						}
					/>
				);
			})}
		</svg>
	);
}
