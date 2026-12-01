import React, { useId, useState } from "react";
import { MapPin, Search, Store, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export default function MapSearchField({
  inputRef, value, onChange, onClear, mode, open, setOpen,
  options, onSelect, onSubmit, status,
}) {
  const listId = useId();
  const [activeKey, setActiveKey] = useState(null);
  const activeIndex = options.findIndex((option) => option.key === activeKey);
  const expanded = open && (options.length > 0 || Boolean(status));
  const vendorOnly = mode !== "all";
  const placeholder = vendorOnly ? "Search vendors by name or category" : "Search addresses, listings, or vendors";

  function handleKey(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      setOpen(false);
      setActiveKey(null);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (options.length) {
        const next = event.key === "ArrowDown" ? activeIndex + 1 : activeIndex <= 0 ? options.length - 1 : activeIndex - 1;
        setActiveKey(options[next % options.length].key);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (expanded && activeIndex >= 0) onSelect(options[activeIndex]);
      else onSubmit();
    }
  }

  return (
    <div className="relative min-w-0 w-full" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button type="button" aria-label="Search" onMouseDown={(event) => event.preventDefault()} onClick={onSubmit}
        className="absolute left-2 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-gray-500">
        <Search className="w-4 h-4" />
      </button>
      <Input ref={inputRef} role="combobox" aria-label={placeholder} placeholder={placeholder}
        aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && activeIndex >= 0 ? listId + "-" + activeIndex : undefined}
        value={value} enterKeyHint="search" autoComplete="off"
        onChange={(event) => { setActiveKey(null); onChange(event.target.value); setOpen(true); }}
        onFocus={() => { setActiveKey(null); setOpen(true); }} onKeyDown={handleKey}
        className="pl-10 pr-10 h-9 text-sm" />
      {value && <button type="button" aria-label="Clear search" onMouseDown={(event) => event.preventDefault()}
        onClick={() => { setActiveKey(null); onClear(); inputRef.current?.focus(); }}
        className="absolute right-2 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-gray-500">
        <X className="w-4 h-4" />
      </button>}
      {expanded && (
        <div className="absolute inset-x-0 top-full z-[1400] mt-1 max-h-[48dvh] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white shadow-lg">
          <div role="listbox" id={listId} aria-label="Search results">
            {options.map((option, index) => {
              const Icon = option.type === "vendor" || option.type === "directory" ? Store : MapPin;
              return <button key={option.key} id={listId + "-" + index} type="button" role="option" tabIndex={-1}
                aria-selected={index === activeIndex} onMouseDown={(event) => event.preventDefault()}
                onClick={() => onSelect(option)}
                className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 aria-selected:bg-slate-100">
                {option.type === "vendor" ? (
                  <Avatar className="h-8 w-8 rounded-md border border-slate-200 bg-white" aria-hidden="true">
                    <AvatarImage src={option.logoUrl} alt="" className="object-contain" />
                    <AvatarFallback className="rounded-md bg-slate-50">
                      <Store className="h-4 w-4 text-[#30675F]" />
                    </AvatarFallback>
                  </Avatar>
                ) : <Icon className="h-4 w-4 shrink-0 text-[#30675F]" aria-hidden="true" />}
                <span className="min-w-0 break-words">{option.label}{option.detail && <small className="block text-xs text-slate-500">{option.detail}</small>}</span>
              </button>;
            })}
          </div>
          {status && <p role="status" className="px-3 py-2 text-xs text-slate-600">{status}</p>}
        </div>
      )}
    </div>
  );
}
