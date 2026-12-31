import { useEffect, useRef, useState } from "react";
import { CalendarIcon } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { isoDateToLocalDate, localDateToIsoDate, normalizeIsoDate } from "@/lib/challan-utils";
import { cn } from "@/lib/utils";

interface DatePickerInputProps {
  id?: string | undefined;
  value: string;
  onChange: (isoDate: string) => void;
  placeholder?: string | undefined;
  className?: string | undefined;
}

/** ক্লিক করলে ক্যালেন্ডার পপওভার খোলে এবং সরাসরি তারিখ টাইপও করা যায় */
export function DatePickerInput({
  id,
  value,
  onChange,
  placeholder = "YYYY-MM-DD বা DD/MM/YYYY",
  className,
}: DatePickerInputProps) {
  const [open, setOpen] = useState(false);
  const [textValue, setTextValue] = useState(value);
  const [formatError, setFormatError] = useState(false);
  const selectedDate = isoDateToLocalDate(value);
  const [visibleMonth, setVisibleMonth] = useState<Date>(() => selectedDate ?? new Date());
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTextValue(value);
    setFormatError(false);
    const nextDate = isoDateToLocalDate(value);
    if (nextDate) setVisibleMonth(nextDate);
  }, [value]);

  const commitTypedText = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setFormatError(false);
      if (value !== "") onChange("");
      return;
    }
    const parsed = normalizeIsoDate(trimmed);
    if (parsed) {
      setFormatError(false);
      setTextValue(parsed);
      const localDate = isoDateToLocalDate(parsed);
      if (localDate) setVisibleMonth(localDate);
      if (parsed !== value) onChange(parsed);
      return;
    }
    setFormatError(true);
  };

  const handleInputChange = (nextRaw: string) => {
    setTextValue(nextRaw);
    setFormatError(false);
    const trimmed = nextRaw.trim();
    if (!trimmed) {
      if (value !== "") onChange("");
      return;
    }
    // পূর্ণ তারিখ টাইপ শেষ হলেই লাইভ ফিল্টার ও ক্যালেন্ডার সিঙ্ক
    if (
      /^([০-৯\d]{4}[-/.][০-৯\d]{1,2}[-/.][০-৯\d]{1,2}|[০-৯\d]{1,2}[-/.][০-৯\d]{1,2}[-/.][০-৯\d]{4})$/.test(
        trimmed,
      )
    ) {
      const parsed = normalizeIsoDate(trimmed);
      if (parsed) {
        const localDate = isoDateToLocalDate(parsed);
        if (localDate) setVisibleMonth(localDate);
        if (parsed !== value) onChange(parsed);
      }
    }
  };

  const handleCalendarSelect = (day: Date | undefined) => {
    if (!day) {
      setTextValue("");
      setFormatError(false);
      onChange("");
      setOpen(false);
      return;
    }
    const iso = localDateToIsoDate(day);
    setTextValue(iso);
    setFormatError(false);
    setVisibleMonth(day);
    onChange(iso);
    setOpen(false);
  };

  return (
    <div className="space-y-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <div ref={anchorRef} className={cn("relative flex w-48 items-center", className)}>
            <input
              id={id}
              type="text"
              inputMode="text"
              autoComplete="off"
              value={textValue}
              placeholder={placeholder}
              onClick={() => setOpen(true)}
              onChange={(e) => handleInputChange(e.target.value)}
              onBlur={() => commitTypedText(textValue)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitTypedText(textValue);
                  setOpen(false);
                } else if (e.key === "Escape") {
                  setOpen(false);
                }
              }}
              aria-invalid={formatError}
              className={cn(
                "input h-9 pr-8 bg-background text-xs font-mono",
                formatError ? "border-destructive focus:outline-destructive" : "",
              )}
            />
            <button
              type="button"
              onClick={() => setOpen((prev) => !prev)}
              aria-label="ক্যালেন্ডার খুলুন"
              className="absolute right-1.5 inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <CalendarIcon className="size-3.5" />
            </button>
          </div>
        </PopoverAnchor>

        <PopoverContent
          align="start"
          className="w-auto p-0"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            const target = e.target;
            if (target instanceof Node && anchorRef.current?.contains(target)) {
              e.preventDefault();
            }
          }}
        >
          <Calendar
            mode="single"
            selected={selectedDate}
            onSelect={handleCalendarSelect}
            month={visibleMonth}
            onMonthChange={setVisibleMonth}
            captionLayout="dropdown"
            startMonth={new Date(2015, 0)}
            endMonth={new Date(2035, 11)}
          />
          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-xs">
            <button
              type="button"
              onClick={() => handleCalendarSelect(new Date())}
              className="font-semibold text-primary hover:underline"
            >
              আজ
            </button>
            <button
              type="button"
              onClick={() => handleCalendarSelect(undefined)}
              className="font-medium text-muted-foreground hover:text-destructive"
            >
              ক্লিয়ার
            </button>
          </div>
        </PopoverContent>
      </Popover>
      {formatError ? (
        <p className="text-[11px] font-medium text-destructive">
          সঠিক তারিখ লিখুন (যেমন: 2026-09-01 বা 01/09/2026)
        </p>
      ) : null}
    </div>
  );
}
