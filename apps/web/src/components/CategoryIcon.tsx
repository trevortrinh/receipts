import type { Category } from "@receipts/schemas";
import {
	AppWindow,
	BedDouble,
	Briefcase,
	Hammer,
	type LucideIcon,
	Megaphone,
	Package,
	Plane,
	Tag,
	Truck,
	Utensils,
	Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS: Record<Category, LucideIcon> = {
	meals: Utensils,
	travel: Plane,
	lodging: BedDouble,
	vehicle: Truck,
	supplies: Package,
	software: AppWindow,
	equipment: Hammer,
	advertising: Megaphone,
	utilities: Zap,
	professional_services: Briefcase,
	other: Tag,
};

export function CategoryIcon({
	category,
	className,
}: {
	category: Category;
	className?: string;
}) {
	const Icon = ICONS[category];
	return (
		<Icon
			aria-hidden
			strokeWidth={1.5}
			className={cn("size-4 shrink-0 text-muted-foreground", className)}
		/>
	);
}
