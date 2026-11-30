/** FogLayer - decorative drifting fog behind all content (REQ-D3.1). */

export function FogLayer() {
  return (
    <div aria-hidden="true" className="rn-fog-layer">
      <div className="rn-fog rn-fog-a rn-fog-drift" />
      <div className="rn-fog rn-fog-b rn-fog-drift" />
    </div>
  );
}
