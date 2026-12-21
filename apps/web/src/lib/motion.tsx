import {
	cubicBezier,
	LazyMotion,
	MotionConfig,
	useReducedMotion,
} from "motion/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

// Split into its own chunk so the animation engine loads after first paint.
const loadFeatures = () => import("./motion-features").then((f) => f.default);

type Bezier = [number, number, number, number];

function readTokens() {
	const css = getComputedStyle(document.documentElement);
	const seconds = (name: string) =>
		Number.parseFloat(css.getPropertyValue(name)) / 1000;
	const ease = css
		.getPropertyValue("--ease-out")
		.match(/-?\d*\.?\d+/g)
		?.map(Number);
	return {
		fast: seconds("--duration-fast"),
		base: seconds("--duration-base"),
		number: seconds("--duration-number"),
		ease: (ease?.length === 4 ? ease : [0.23, 1, 0.32, 1]) as Bezier,
	};
}

// The tokens never change after load, so every caller shares one read.
let cached: ReturnType<typeof readTokens> | undefined;
const tokens = () => {
	cached ??= readTokens();
	return cached;
};

// Durations and the curve come from index.css. Reduced motion zeroes the
// durations because reducedMotion="user" alone only strips transforms.
export function useMotionTokens() {
	const reduce = useReducedMotion();
	return useMemo(() => {
		const t = tokens();
		if (!reduce) return t;
		return { ...t, fast: 0, base: 0, number: 0 };
	}, [reduce]);
}

export function MotionProvider({ children }: { children: ReactNode }) {
	const t = useMotionTokens();
	return (
		<LazyMotion features={loadFeatures} strict>
			<MotionConfig
				reducedMotion="user"
				transition={{ duration: t.base, ease: t.ease }}
			>
				{children}
			</MotionConfig>
		</LazyMotion>
	);
}

export function AnimatedNumber({
	value,
	format,
}: {
	value: number;
	format: (n: number) => string;
}) {
	const { number, ease } = useMotionTokens();
	const el = useRef<HTMLSpanElement>(null);
	const shown = useRef(value);
	const animating = useRef(false);
	const fmt = useRef(format);
	fmt.current = format;
	const [initial] = useState(() => format(value));
	// Starts from whatever is on screen, so a change mid-tween never jumps.
	useEffect(() => {
		const node = el.current;
		if (!node) return;
		const from = shown.current;
		if (number === 0 || from === value) {
			animating.current = false;
			shown.current = value;
			node.textContent = fmt.current(value);
			return;
		}
		const curve = cubicBezier(...ease);
		const start = performance.now();
		let frame = 0;
		animating.current = true;
		const tick = (now: number) => {
			const t = Math.min((now - start) / (number * 1000), 1);
			shown.current = from + (value - from) * curve(t);
			node.textContent = fmt.current(shown.current);
			if (t < 1) {
				frame = requestAnimationFrame(tick);
			} else {
				animating.current = false;
			}
		};
		frame = requestAnimationFrame(tick);
		return () => {
			animating.current = false;
			cancelAnimationFrame(frame);
		};
	}, [value, number, ease]);
	// Keep the displayed text in step when only format (e.g. currency) changes.
	useEffect(() => {
		const node = el.current;
		if (node && !animating.current) node.textContent = format(shown.current);
	}, [format]);
	return <span ref={el}>{initial}</span>;
}
