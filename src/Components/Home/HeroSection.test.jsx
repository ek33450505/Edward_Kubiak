/**
 * HeroSection.test.jsx — render tests for the hero and its reserved facility-field slot.
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HeroSection from "./HeroSection";
import { ATLAS_STATS } from "../../data/atlasStats";
import { ATLAS_POINTS } from "../../data/atlasPoints";
import { statusLabel } from "../../lib/facilityField";

// "2026-11-30" -> "30 Nov 2026", read in UTC so the day can't shift with the runner's zone.
const [year, month, day] = ATLAS_POINTS.asOf.split("-").map(Number);
const snapshotDate = `${day} ${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[month - 1]} ${year}`;

const renderHero = () => render(<MemoryRouter><HeroSection /></MemoryRouter>);

describe("HeroSection", () => {
  it("renders a single h1 with the name", () => {
    renderHero();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "Edward Kubiak" })).toBeInTheDocument();
  });

  it("links the primary CTAs", () => {
    renderHero();
    expect(screen.getByRole("link", { name: /view work/i })).toHaveAttribute("href", "/projects");
    expect(screen.getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
    expect(screen.getByRole("link", { name: /how i work with agents/i })).toHaveAttribute("href", "/practice");
  });
});

describe("HeroSection — facility-field slot", () => {
  it("reserves an aria-hidden body whose aspect ratio follows the data layout", () => {
    const { container } = renderHero();
    const slot = container.querySelector('[data-slot="facility-field"]');
    expect(slot).toBeInTheDocument();
    expect(slot).toHaveAttribute("aria-hidden", "true");
    expect(slot.style.aspectRatio.replace(/\s/g, "")).toBe(`${ATLAS_POINTS.w}/${ATLAS_POINTS.h}`);
  });

  it("keeps the coverage caption outside the aria-hidden body so it stays readable", () => {
    const { container } = renderHero();
    const slot = container.querySelector('[data-slot="facility-field"]');
    const caption = screen.getByText(ATLAS_STATS.coverage);
    expect(slot.contains(caption)).toBe(false);
    expect(caption.closest('[aria-hidden="true"]')).toBeNull();
  });

  it("shows the facility count from the stats feed", () => {
    renderHero();
    expect(screen.getByText(`${ATLAS_STATS.facilities.toLocaleString("en-US")} facilities`)).toBeInTheDocument();
  });

  it("says the map is a dated U.S.-only snapshot, visibly, outside the hidden slot", () => {
    renderHero();
    const note = screen.getByText(`Map: U.S. sites, ${snapshotDate}`);
    expect(note).not.toHaveClass("sr-only");
    expect(note.closest('[aria-hidden="true"]')).toBeNull();
  });

  it("does not call the map live", () => {
    renderHero();
    expect(screen.getByText("Compute Atlas")).toBeInTheDocument();
    expect(screen.queryByText(/live registry/i)).toBeNull();
  });

  it("does not label the panel with the map-point count", () => {
    renderHero();
    expect(screen.queryByText(/\d[\d,]*\s+sites\b/)).toBeNull();
  });

  it("lists all five statuses without point counts", () => {
    renderHero();
    const items = within(screen.getByRole("list", { name: "Facility status legend" })).getAllByRole("listitem");
    expect(items).toHaveLength(Object.keys(ATLAS_POINTS.byStatus).length);
    Object.keys(ATLAS_POINTS.byStatus).forEach((name, i) => {
      expect(items[i]).toHaveTextContent(statusLabel(name));
      expect(items[i].textContent).not.toMatch(/\d/);
    });
  });

  it("links to the live map in a new tab", () => {
    renderHero();
    const link = screen.getByRole("link", { name: "Explore the live map (opens in new tab)" });
    expect(link).toHaveAttribute("href", "https://www.compute-atlas.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("describes the map for screen readers outside the aria-hidden slot", () => {
    const { container } = renderHero();
    const slot = container.querySelector('[data-slot="facility-field"]');
    const sentence = screen.getByText(/Map of U\.S\. facilities in Compute Atlas as of .*, colored by status as listed below\./);
    expect(sentence).toHaveClass("sr-only");
    expect(sentence).toHaveTextContent(`as of ${snapshotDate}`);
    expect(slot.contains(sentence)).toBe(false);
  });
});
