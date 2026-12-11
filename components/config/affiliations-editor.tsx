"use client";

import { useState } from "react";
import {
  BriefcaseIcon,
  GraduationCapIcon,
  MapPinIcon,
  PlusIcon,
  Trash2Icon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AffiliationEntry, ProfileAffiliations } from "@/lib/config/types";

interface AffiliationsEditorProps {
  affiliations: ProfileAffiliations;
  onChange: (next: ProfileAffiliations) => void;
}

export function AffiliationsEditor({
  affiliations,
  onChange,
}: AffiliationsEditorProps) {
  const [schoolName, setSchoolName] = useState("");
  const [schoolAliases, setSchoolAliases] = useState("");
  const [schoolYears, setSchoolYears] = useState("");

  const [empName, setEmpName] = useState("");
  const [empRole, setEmpRole] = useState("");
  const [empYears, setEmpYears] = useState("");

  const [cityDraft, setCityDraft] = useState("");
  const [communityDraft, setCommunityDraft] = useState("");

  function addSchool() {
    const name = schoolName.trim();
    if (!name) return;
    const aliases = schoolAliases
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const entry: AffiliationEntry = {
      id: `school-${Date.now()}`,
      name,
      aliases,
      years: schoolYears.trim() || undefined,
    };
    onChange({
      ...affiliations,
      schools: [...affiliations.schools, entry],
    });
    setSchoolName("");
    setSchoolAliases("");
    setSchoolYears("");
  }

  function addEmployer() {
    const name = empName.trim();
    if (!name) return;
    const entry: AffiliationEntry = {
      id: `emp-${Date.now()}`,
      name,
      aliases: [],
      role: empRole.trim() || undefined,
      years: empYears.trim() || undefined,
    };
    onChange({
      ...affiliations,
      pastEmployers: [...affiliations.pastEmployers, entry],
    });
    setEmpName("");
    setEmpRole("");
    setEmpYears("");
  }

  function addSimpleTag(key: "cities" | "communities", raw: string) {
    const cleaned = raw.trim();
    if (!cleaned) return;
    if (
      affiliations[key].some(
        (existing) => existing.toLowerCase() === cleaned.toLowerCase()
      )
    ) {
      return;
    }
    onChange({
      ...affiliations,
      [key]: [...affiliations[key], cleaned],
    });
  }

  return (
    <div className="rounded-[0.15rem] border border-border/70 bg-card/50 p-4">
      <div className="space-y-1 border-b border-border/50 pb-3">
        <div className="flex items-center gap-2">
          <GraduationCapIcon className="size-4 text-primary" />
          <h3 className="font-heading text-[14px] font-semibold text-foreground">
            Background &amp; Affiliations
          </h3>
        </div>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          Powers Tier 3 shared-affinity matching across decision-makers (e.g.,
          fellow SMU Mustang or former colleague) even when you don&apos;t share a
          direct LinkedIn contact.
        </p>
      </div>

      <div className="mt-4 space-y-5">
        {/* Past Employers Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              <BriefcaseIcon className="size-3" />
              <span>Past Employers &amp; Organizations</span>
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">
              {affiliations.pastEmployers.length}{" "}
              {affiliations.pastEmployers.length === 1 ? "role" : "roles"}
            </span>
          </div>

          <div className="overflow-hidden rounded-[0.15rem] border border-border/70 bg-background">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 px-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Company / Organization
                  </TableHead>
                  <TableHead className="h-8 px-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Role / Title
                  </TableHead>
                  <TableHead className="h-8 w-28 px-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Years
                  </TableHead>
                  <TableHead className="h-8 w-20 px-3 text-right font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {affiliations.pastEmployers.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={4}
                      className="px-3 py-3.5 text-center text-[12px] text-muted-foreground"
                    >
                      No past employers added yet. Add roles below to spot shared-colleague bridges.
                    </TableCell>
                  </TableRow>
                ) : (
                  affiliations.pastEmployers.map((emp) => (
                    <TableRow key={emp.id}>
                      <TableCell className="px-3 py-2 text-[12.5px] font-medium whitespace-normal text-foreground">
                        {emp.name}
                      </TableCell>
                      <TableCell className="px-3 py-2 text-[12px] whitespace-normal text-muted-foreground">
                        {emp.role || "—"}
                      </TableCell>
                      <TableCell className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                        {emp.years || "—"}
                      </TableCell>
                      <TableCell className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          aria-label={`Remove ${emp.name}`}
                          onClick={() =>
                            onChange({
                              ...affiliations,
                              pastEmployers: affiliations.pastEmployers.filter(
                                (item) => item.id !== emp.id
                              ),
                            })
                          }
                          className="cursor-pointer rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                        >
                          <Trash2Icon className="size-3.5" />
                        </button>
                      </TableCell>
                    </TableRow>
                  ))
                )}

                {/* Inline Add Row */}
                <TableRow className="bg-muted/20 hover:bg-muted/20">
                  <TableCell className="p-2">
                    <Input
                      value={empName}
                      onChange={(e) => setEmpName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addEmployer();
                        }
                      }}
                      placeholder="Company / Org (e.g. SMU, Acme Corp)"
                      aria-label="Past employer company or organization"
                      className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
                    />
                  </TableCell>
                  <TableCell className="p-2">
                    <Input
                      value={empRole}
                      onChange={(e) => setEmpRole(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addEmployer();
                        }
                      }}
                      placeholder="Role / Title (e.g. Executive Assistant)"
                      aria-label="Past employer role or title"
                      className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
                    />
                  </TableCell>
                  <TableCell className="p-2">
                    <Input
                      value={empYears}
                      onChange={(e) => setEmpYears(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addEmployer();
                        }
                      }}
                      placeholder="2021–2025"
                      aria-label="Past employer years"
                      className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
                    />
                  </TableCell>
                  <TableCell className="p-2 text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addEmployer}
                      disabled={!empName.trim()}
                      className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
                    >
                      <PlusIcon className="mr-1 size-3" />
                      Add
                    </Button>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </div>

        {/* Schools / Alma Mater Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              <GraduationCapIcon className="size-3" />
              <span>Schools &amp; Alumni</span>
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">
              {affiliations.schools.length}{" "}
              {affiliations.schools.length === 1 ? "school" : "schools"}
            </span>
          </div>

          <div className="overflow-hidden rounded-[0.15rem] border border-border/70 bg-background">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 px-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    School
                  </TableHead>
                  <TableHead className="h-8 px-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Aliases
                  </TableHead>
                  <TableHead className="h-8 w-28 px-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Years
                  </TableHead>
                  <TableHead className="h-8 w-20 px-3 text-right font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {affiliations.schools.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={4}
                      className="px-3 py-3.5 text-center text-[12px] text-muted-foreground"
                    >
                      No schools added yet. Add your alma mater and aliases (e.g. SMU, SMU Cox) below.
                    </TableCell>
                  </TableRow>
                ) : (
                  affiliations.schools.map((school) => (
                    <TableRow key={school.id}>
                      <TableCell className="px-3 py-2 text-[12.5px] font-medium whitespace-normal text-foreground">
                        {school.name}
                      </TableCell>
                      <TableCell className="px-3 py-2 text-[12px] whitespace-normal text-muted-foreground">
                        {school.aliases.length > 0
                          ? school.aliases.join(", ")
                          : "—"}
                      </TableCell>
                      <TableCell className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                        {school.years || "—"}
                      </TableCell>
                      <TableCell className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          aria-label={`Remove ${school.name}`}
                          onClick={() =>
                            onChange({
                              ...affiliations,
                              schools: affiliations.schools.filter(
                                (s) => s.id !== school.id
                              ),
                            })
                          }
                          className="cursor-pointer rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                        >
                          <Trash2Icon className="size-3.5" />
                        </button>
                      </TableCell>
                    </TableRow>
                  ))
                )}

                {/* Inline Add Row */}
                <TableRow className="bg-muted/20 hover:bg-muted/20">
                  <TableCell className="p-2">
                    <Input
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSchool();
                        }
                      }}
                      placeholder="e.g. Southern Methodist University"
                      aria-label="School name"
                      className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
                    />
                  </TableCell>
                  <TableCell className="p-2">
                    <Input
                      value={schoolAliases}
                      onChange={(e) => setSchoolAliases(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSchool();
                        }
                      }}
                      placeholder="Aliases (e.g. SMU, SMU Cox)"
                      aria-label="School aliases"
                      className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
                    />
                  </TableCell>
                  <TableCell className="p-2">
                    <Input
                      value={schoolYears}
                      onChange={(e) => setSchoolYears(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSchool();
                        }
                      }}
                      placeholder="2016–2020"
                      aria-label="School years"
                      className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
                    />
                  </TableCell>
                  <TableCell className="p-2 text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addSchool}
                      disabled={!schoolName.trim()}
                      className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
                    >
                      <PlusIcon className="mr-1 size-3" />
                      Add
                    </Button>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </div>

        {/* Cities & Communities side-by-side */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              <MapPinIcon className="size-3" />
              <span>Cities &amp; Regions</span>
            </div>
            {affiliations.cities.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {affiliations.cities.map((city) => (
                  <span
                    key={city}
                    className="inline-flex items-center gap-1.5 rounded-[0.15rem] border border-border/70 bg-muted/40 px-2 py-0.5 text-[12px]"
                  >
                    <span>{city}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${city}`}
                      onClick={() =>
                        onChange({
                          ...affiliations,
                          cities: affiliations.cities.filter((c) => c !== city),
                        })
                      }
                      className="cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <Input
                value={cityDraft}
                onChange={(e) => setCityDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSimpleTag("cities", cityDraft);
                    setCityDraft("");
                  }
                }}
                placeholder="e.g. Dallas, TX"
                className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  addSimpleTag("cities", cityDraft);
                  setCityDraft("");
                }}
                disabled={!cityDraft.trim()}
                className="h-8 shrink-0 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
              >
                Add
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              <UsersIcon className="size-3" />
              <span>Communities &amp; Alumni Groups</span>
            </div>
            {affiliations.communities.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {affiliations.communities.map((comm) => (
                  <span
                    key={comm}
                    className="inline-flex items-center gap-1.5 rounded-[0.15rem] border border-border/70 bg-muted/40 px-2 py-0.5 text-[12px]"
                  >
                    <span>{comm}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${comm}`}
                      onClick={() =>
                        onChange({
                          ...affiliations,
                          communities: affiliations.communities.filter(
                            (c) => c !== comm
                          ),
                        })
                      }
                      className="cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <Input
                value={communityDraft}
                onChange={(e) => setCommunityDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSimpleTag("communities", communityDraft);
                    setCommunityDraft("");
                  }
                }}
                placeholder="e.g. EA Collective, SMU Alumni"
                className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  addSimpleTag("communities", communityDraft);
                  setCommunityDraft("");
                }}
                disabled={!communityDraft.trim()}
                className="h-8 shrink-0 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
              >
                Add
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
