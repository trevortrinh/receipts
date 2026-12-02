import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type Mode, PALETTES, type Palette, useTheme } from "@/lib/theme";

const MODE_ITEMS: { mode: Mode; label: string; Icon: typeof Sun }[] = [
	{ mode: "light", label: "Light", Icon: Sun },
	{ mode: "dark", label: "Dark", Icon: Moon },
];

/** Light or dark, and the accent palette. Top right of the header. */
export function ThemeMenu() {
	const [theme, setTheme] = useTheme();
	const Current = theme.mode === "dark" ? Moon : Sun;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					size="icon"
					aria-label="Theme"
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
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
