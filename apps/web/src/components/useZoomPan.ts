import type { Box } from "@receipts/schemas";
import { useCallback, useEffect, useRef, useState } from "react";

const MAX_SCALE = 4;
const DOUBLE_CLICK_SCALE = 2;
const BUTTON_STEP = 1.5;
const DRAG_SLOP_PX = 4;
const EDGE_MARGIN_PX = 24;
// Long enough to outlast a zoom transition (--duration-base), so the layer
// hint drops once the stage is still and the browser repaints it sharp.
const LAYER_IDLE_MS = 300;
const SNAP_EPSILON = 1.001;

type View = { s: number; x: number; y: number };
type Point = { x: number; y: number };

const clamp = (v: number, lo: number, hi: number) =>
	Math.min(hi, Math.max(lo, v));

/**
 * Zoom and pan for a stage that fills its viewport at scale 1. The view is a
 * transform written straight to the stage, so tracking never goes through
 * React. A pointer drag moves the stage 1:1. Button, double-click and
 * pan-to-box moves ease with a CSS transition, which a new gesture can catch
 * mid-flight.
 */
export function useZoomPan() {
	const viewportRef = useRef<HTMLDivElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const view = useRef<View>({ s: 1, x: 0, y: 0 });
	const [atMin, setAtMin] = useState(true);
	const [atMax, setAtMax] = useState(false);
	const layerTimer = useRef(0);

	const commit = useCallback((target: View, animate: boolean) => {
		const viewport = viewportRef.current;
		const stage = stageRef.current;
		if (!viewport || !stage) return;
		const w = viewport.clientWidth;
		const h = viewport.clientHeight;
		const s = clamp(target.s, 1, MAX_SCALE);
		const next = {
			s,
			x: clamp(target.x, w - w * s, 0),
			y: clamp(target.y, h - h * s, 0),
		};
		view.current = next;
		const reduce = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;
		stage.style.transition =
			animate && !reduce
				? "transform var(--duration-base) var(--ease-out)"
				: "none";
		stage.style.willChange = "transform";
		window.clearTimeout(layerTimer.current);
		layerTimer.current = window.setTimeout(() => {
			stage.style.willChange = "";
		}, LAYER_IDLE_MS);
		stage.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.s})`;
		stage.style.setProperty("--zoom", String(s));
		setAtMin(s < SNAP_EPSILON);
		setAtMax(s > MAX_SCALE - 0.001);
	}, []);

	// Adopt wherever an in-flight transition has got to, so a new gesture
	// continues from what the user sees instead of jumping to the old target.
	const settle = useCallback(() => {
		const stage = stageRef.current;
		if (!stage || stage.style.transition === "none") return;
		const m = new DOMMatrixReadOnly(getComputedStyle(stage).transform);
		view.current = { s: m.a, x: m.e, y: m.f };
		commit(view.current, false);
	}, [commit]);

	const zoomAround = useCallback(
		(scale: number, at: Point, animate: boolean) => {
			const v = view.current;
			const s = clamp(scale, 1, MAX_SCALE);
			const ratio = s / v.s;
			commit(
				{ s, x: at.x - (at.x - v.x) * ratio, y: at.y - (at.y - v.y) * ratio },
				animate,
			);
		},
		[commit],
	);

	const center = useCallback((): Point => {
		const viewport = viewportRef.current;
		return {
			x: (viewport?.clientWidth ?? 0) / 2,
			y: (viewport?.clientHeight ?? 0) / 2,
		};
	}, []);

	const zoomIn = useCallback(() => {
		zoomAround(view.current.s * BUTTON_STEP, center(), true);
	}, [zoomAround, center]);
	const zoomOut = useCallback(() => {
		zoomAround(view.current.s / BUTTON_STEP, center(), true);
	}, [zoomAround, center]);
	const fit = useCallback(() => {
		commit({ s: 1, x: 0, y: 0 }, true);
	}, [commit]);

	const panToBox = useCallback(
		(box: Box) => {
			const viewport = viewportRef.current;
			const v = view.current;
			if (!viewport || v.s < SNAP_EPSILON) return;
			const w = viewport.clientWidth;
			const h = viewport.clientHeight;
			const shift = (lo: number, hi: number, size: number) => {
				if (hi - lo > size - 2 * EDGE_MARGIN_PX)
					return size / 2 - (lo + hi) / 2;
				if (lo < EDGE_MARGIN_PX) return EDGE_MARGIN_PX - lo;
				if (hi > size - EDGE_MARGIN_PX) return size - EDGE_MARGIN_PX - hi;
				return 0;
			};
			const cur = view.current;
			commit(
				{
					s: cur.s,
					x:
						cur.x +
						shift(box[0] * w * cur.s + cur.x, box[2] * w * cur.s + cur.x, w),
					y:
						cur.y +
						shift(box[1] * h * cur.s + cur.y, box[3] * h * cur.s + cur.y, h),
				},
				true,
			);
		},
		[commit],
	);

	useEffect(() => {
		const viewport = viewportRef.current;
		if (!viewport) return;
		const local = (e: { clientX: number; clientY: number }): Point => {
			const r = viewport.getBoundingClientRect();
			return { x: e.clientX - r.left, y: e.clientY - r.top };
		};

		const onWheel = (e: WheelEvent) => {
			const zooming = e.ctrlKey || e.metaKey;
			if (!zooming && view.current.s < SNAP_EPSILON) return;
			e.preventDefault();
			settle();
			if (zooming) {
				// A trackpad pinch arrives as small ctrl+wheel deltas; a mouse wheel
				// as large ones, so cap the step per event.
				const d = clamp(e.deltaY, -25, 25);
				zoomAround(view.current.s * Math.exp(-d * 0.012), local(e), false);
			} else {
				const v = view.current;
				commit({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }, false);
			}
		};

		const pointers = new Map<number, Point>();
		let origin: View = view.current;
		let start: Point = { x: 0, y: 0 };
		let pinchStart: { dist: number; mid: Point } | null = null;
		let dragging = false;
		let suppressClick = false;

		const spread = () => {
			const [a, b] = [...pointers.values()];
			if (!a || !b) return null;
			return {
				dist: Math.hypot(a.x - b.x, a.y - b.y),
				mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
			};
		};

		const rebase = () => {
			origin = view.current;
			const [p] = [...pointers.values()];
			if (p) start = p;
		};

		const onDown = (e: PointerEvent) => {
			if (e.pointerType === "mouse" && e.button !== 0) return;
			settle();
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			if (pointers.size === 1) {
				dragging = false;
				rebase();
			} else if (pointers.size === 2) {
				const s = spread();
				if (s) {
					pinchStart = { dist: s.dist, mid: s.mid };
					origin = view.current;
					dragging = true;
				}
			}
		};

		const onMove = (e: PointerEvent) => {
			if (!pointers.has(e.pointerId)) return;
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			if (pointers.size === 2 && pinchStart) {
				const now = spread();
				if (!now || pinchStart.dist === 0) return;
				const r = viewport.getBoundingClientRect();
				const s = clamp(origin.s * (now.dist / pinchStart.dist), 1, MAX_SCALE);
				const ratio = s / origin.s;
				const anchor = {
					x: pinchStart.mid.x - r.left,
					y: pinchStart.mid.y - r.top,
				};
				commit(
					{
						s,
						x: now.mid.x - r.left - (anchor.x - origin.x) * ratio,
						y: now.mid.y - r.top - (anchor.y - origin.y) * ratio,
					},
					false,
				);
				return;
			}
			if (pointers.size !== 1 || origin.s < SNAP_EPSILON) return;
			const dx = e.clientX - start.x;
			const dy = e.clientY - start.y;
			if (!dragging && Math.hypot(dx, dy) < DRAG_SLOP_PX) return;
			if (!dragging) {
				dragging = true;
				viewport.setPointerCapture(e.pointerId);
				viewport.dataset.panning = "true";
			}
			commit({ s: origin.s, x: origin.x + dx, y: origin.y + dy }, false);
		};

		const onUp = (e: PointerEvent) => {
			if (!pointers.delete(e.pointerId)) return;
			pinchStart = null;
			if (pointers.size === 0) {
				if (dragging) {
					suppressClick = true;
					setTimeout(() => {
						suppressClick = false;
					}, 0);
				}
				dragging = false;
				delete viewport.dataset.panning;
			} else {
				rebase();
			}
		};

		const onClickCapture = (e: MouseEvent) => {
			if (!suppressClick) return;
			e.stopPropagation();
			e.preventDefault();
		};

		const onDoubleClick = (e: MouseEvent) => {
			if (view.current.s > SNAP_EPSILON) commit({ s: 1, x: 0, y: 0 }, true);
			else zoomAround(DOUBLE_CLICK_SCALE, local(e), true);
		};

		const observer = new ResizeObserver(() => commit(view.current, false));
		observer.observe(viewport);

		viewport.addEventListener("wheel", onWheel, { passive: false });
		viewport.addEventListener("pointerdown", onDown);
		viewport.addEventListener("pointermove", onMove);
		viewport.addEventListener("pointerup", onUp);
		viewport.addEventListener("pointercancel", onUp);
		viewport.addEventListener("click", onClickCapture, true);
		viewport.addEventListener("dblclick", onDoubleClick);
		return () => {
			observer.disconnect();
			window.clearTimeout(layerTimer.current);
			viewport.removeEventListener("wheel", onWheel);
			viewport.removeEventListener("pointerdown", onDown);
			viewport.removeEventListener("pointermove", onMove);
			viewport.removeEventListener("pointerup", onUp);
			viewport.removeEventListener("pointercancel", onUp);
			viewport.removeEventListener("click", onClickCapture, true);
			viewport.removeEventListener("dblclick", onDoubleClick);
		};
	}, [commit, settle, zoomAround]);

	return {
		viewportRef,
		stageRef,
		atMin,
		atMax,
		zoomIn,
		zoomOut,
		fit,
		panToBox,
	};
}
