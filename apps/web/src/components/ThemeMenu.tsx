import { useQuery } from "@tanstack/react-query";
import { Activity, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { type Mode, PALETTES, type Palette, useTheme } from "@/lib/theme";

const MODE_ITEMS: { mode: Mode; label: string; Icon: typeof Sun }[] = [
	{ mode: "light", label: "Light", Icon: Sun },
	{ mode: "dark", label: "Dark", Icon: Moon },
];

/** Light or dark, the accent palette, and Phoenix's traces when the API names them. Top right of the header. */
export function ThemeMenu() {
	const [theme, setTheme] = useTheme();
	const tracesUrl = useQuery({
		queryKey: ["meta"],
		queryFn: api.meta,
		staleTime: Number.POSITIVE_INFINITY,
	}).data?.tracesUrl;
	const Current = theme.mode === "dark" ? Moon : Sun;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					size="icon"
					aria-label="Settings"
					className="text-muted-foreground hover:text-foreground"
				>
					<Current strokeWidth={1.75} />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="min-w-48">
				<DropdownMenuLabel>Appearance</DropdownMenuLabel>
				<DropdownMenuRadioGroup
					value={theme.mode}
					onValueChange={(mode) => setTheme({ mode: mode as Mode })}
				>
					{MODE_ITEMS.map(({ mode, label, Icon }) => (
						<DropdownMenuRadioItem key={mode} value={mode}>
							<Icon strokeWidth={1.75} />
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
				<DropdownMenuSeparator />
				<DropdownMenuLabel>Color</DropdownMenuLabel>
				<DropdownMenuRadioGroup
					value={theme.palette}
					onValueChange={(palette) => setTheme({ palette: palette as Palette })}
				>
					{PALETTES.map(({ key, label, swatch }) => (
						<DropdownMenuRadioItem
							key={key}
							value={key}
							onSelect={(e) => e.preventDefault()}
						>
							<span
								aria-hidden
								className="size-3.5 rounded-full ring-1 ring-foreground/10"
								style={{ background: swatch }}
							/>
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
				{tracesUrl && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem asChild>
							<a href={tracesUrl} target="_blank" rel="noreferrer">
								<Activity strokeWidth={1.75} />
								Traces
							</a>
						</DropdownMenuItem>
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
