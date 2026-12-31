# NIGHT//SHIFT — game architecture & UE5 starter plan

The repository currently ships a playable, dependency-free browser arcade slice of the pitch. It is an executable design prototype—not an Unreal Engine project or a claim that Lumen/Nanite are running in the browser. The canvas build uses a perspective highway, traffic, rain, drift scoring, pursuit pressure, and touch controls to make the core loop testable. This document maps that loop to a production UE5 implementation.

## Production system architecture

```text
NShiftGameInstance (settings, profile, garage, persistent bests)
└── NShiftGameMode (run lifecycle, event/session rules)
    ├── NShiftPlayerController (input mapping, HUD, pause)
    └── BP_RaceRoute (spline route, checkpoints, spawn volumes)
        ├── BP_PlayerCar (ANShiftVehiclePawn + Chaos Vehicles)
        │   ├── Drift/traction/boost components
        │   ├── camera rig + post process
        │   └── Niagara tire smoke, spray, sparks
        ├── BP_TrafficDirector (pooled ambient traffic)
        ├── BP_PursuitDirector (heat, dispatch, intercept, escape)
        ├── BP_WeatherDirector (rain, wetness, visibility, audio)
        └── BP_WorldDistrict (streamed Nanite city blocks, lights, signage)
```

Keep simulation authoritative and data-driven. `UNShiftVehicleTuning` assets own per-car handling values; `UNShiftWeatherProfile` owns grip, rain rate, wind, and visibility; `UNShiftRouteDefinition` owns spline/checkpoint and encounter data. Components communicate through small event payloads (speed, drift quality, collision, pursuit heat) rather than reaching into the HUD. Pool traffic, pursuit vehicles, and short-lived Niagara emitters. Stream district cells around the route and keep far traffic on a cheaper update cadence.

### UE5 rendering setup

- Start from the **Vehicle** template with Chaos Vehicles. Enable Lumen GI and Lumen Reflections in project/scene settings; use hardware ray tracing and hit lighting where the target platform supports it. Keep a screen-space/reflection fallback for lower tiers.
- Build the highway, buildings, bridges, and static props as Nanite-friendly meshes. Nanite is for detailed static world geometry—not the player vehicle, deforming road, or every tiny particle. Use HLODs and World Partition for the city.
- Make wetness a material parameter: blend asphalt roughness down (for example 0.72 → 0.12), darken albedo slightly, increase clear-coat/specular response, and drive puddle masks from a tiling noise/road mask. Wetness comes from the weather director with a short material interpolation. Lumen reflections plus hardware RT on supported quality tiers give the puddles and neon stronger response; verify the result on each target GPU.
- Add a restrained post-process camera stack: exposure compensation, local contrast, bloom around emissive signs, chromatic aberration only as a subtle impact cue, and speed/boost-driven motion blur. Do not blur the HUD. Rain streaks, tire spray, smoke, and impact sparks belong in Niagara; use distance/significance budgets.
- Use emissive signs with a controlled luminance range and real practical lights sparingly. Dynamic wet-road reflections are expensive: limit overlapping shadowed lights and use reflection captures/SSR fallbacks for distant set dressing.

## Core run loop

1. **Enter a run:** select a tuned car and route, then spawn at a checkpoint with traffic and weather seeded for the session.
2. **Build pace:** throttle and steer through traffic. Speed raises the score rate; clean near misses award a burst without forcing a collision.
3. **Commit to a drift:** use the handbrake, steering angle, speed, and surface grip to enter/hold/recover a slide. A quality evaluator scores angle + speed + duration, then banks the chain on recovery. Excessive angle or a wall hit breaks the chain.
4. **Manage risk:** style and reckless speed build pursuit heat. Dispatch escalates from distant tailing units to active blockers/interceptors. Break line of sight, take a route split, or keep enough distance to cool heat and lose the tail.
5. **Spend boost / survive:** boost trades stored energy for a speed surge and more attention. Collision, road departure, or a successful police box ends the run; finish a route/checkpoint event to bank rewards and unlock tuning.
6. **Garage progression:** spend earned cash on grip, gearbox, boost, and cosmetics. Keep car identity in data assets rather than hard-coding it into vehicle logic.

A full game adds route objectives, checkpoint timing, garage persistence, replay/ghost data, accessibility presets, controller remapping, and a scalable graphics menu. The current slice intentionally keeps the loop compact: accelerate, weave, drift, build heat, and escape.

## C++ / Blueprint starter layout

```text
Source/NightShift/
  NightShift.Build.cs
  Public/
    Vehicle/NShiftVehiclePawn.h
    Vehicle/NShiftDriftComponent.h
    Vehicle/NShiftVehicleTuning.h
    Pursuit/NShiftPursuitDirector.h
    World/NShiftWeatherDirector.h
    Game/NShiftGameMode.h
  Private/ (matching .cpp files)
Content/
  Blueprints/Vehicle/BP_PlayerGT_RS (parent: ANShiftVehiclePawn)
  Blueprints/AI/BP_PursuitCar, BP_TrafficCar
  Blueprints/World/BP_RaceRoute, BP_WeatherDirector
  Data/DA_GT_RS_Tuning, DA_Executive_Tuning, DA_Rain_Night
  Input/IMC_Drive, IA_Throttle, IA_Steer, IA_Handbrake, IA_Boost
  VFX/NS_TireSmoke, NS_TireSpray, NS_ImpactSparks
  Materials/M_Asphalt_Wet, MI_Asphalt_Rain
```

Suggested public API surface (implement in the module; Blueprints author content and presentation):

```cpp
// NShiftDriftComponent.h — attached to the Chaos vehicle pawn.
#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "NShiftDriftComponent.generated.h"

USTRUCT(BlueprintType)
struct FDriftTelemetry {
    GENERATED_BODY()
    UPROPERTY(BlueprintReadOnly) float AngleDegrees = 0.f;
    UPROPERTY(BlueprintReadOnly) float SpeedKmh = 0.f;
    UPROPERTY(BlueprintReadOnly) float Quality = 0.f;
    UPROPERTY(BlueprintReadOnly) bool bIsDrifting = false;
};
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnDriftTelemetryChanged,
    const FDriftTelemetry&, Telemetry);

UCLASS(ClassGroup=(NShift), meta=(BlueprintSpawnableComponent))
class NIGHTSHIFT_API UNShiftDriftComponent : public UActorComponent {
    GENERATED_BODY()
public:
    UFUNCTION(BlueprintCallable) void SetHandbrakeHeld(bool bHeld);
    UFUNCTION(BlueprintCallable) void SetSurfaceGrip(float Grip01);
    UFUNCTION(BlueprintPure) FDriftTelemetry GetTelemetry() const { return Telemetry; }
    UPROPERTY(BlueprintAssignable) FOnDriftTelemetryChanged OnTelemetryChanged;
protected:
    virtual void BeginPlay() override;
    virtual void TickComponent(float DeltaTime, ELevelTick TickType,
        FActorComponentTickFunction* ThisTickFunction) override;
private:
    UPROPERTY() FDriftTelemetry Telemetry;
    float DriftChainSeconds = 0.f;
    float SurfaceGrip = 1.f;
    bool bHandbrakeHeld = false;
};
```

`ANShiftVehiclePawn` owns the Chaos movement component and Enhanced Input bindings; it delegates drift evaluation to the component and exposes tuning through a `UPrimaryDataAsset`. `ANShiftPursuitDirector` subscribes to run events and owns heat/escalation state; its Blueprint child chooses sirens, VO, and encounter staging. `ANShiftWeatherDirector` replicates a compact weather state and updates a Material Parameter Collection plus Niagara/audio parameters. `BP_PlayerGT_RS` wires cameras, mesh, socket locations, and VFX; it should not reimplement vehicle physics in graph nodes.

### Blueprint authoring responsibilities

- **BP_PlayerGT_RS:** mesh/wheel setup, camera boom, camera lag, boost camera FOV, surface traces, VFX sockets, tuning asset assignment.
- **BP_RaceRoute:** spline, checkpoint gates, streamed district bounds, traffic spawn lanes, route splits, event triggers.
- **BP_PursuitDirector child:** heat thresholds, dispatch delay, unit pool, interceptor behavior, escape/bust presentation. Put navigation and perception in AI controllers/Behavior Trees, not in the HUD.
- **BP_WeatherDirector child:** blend rain profile, wet asphalt MPC values, fog, precipitation emitters, lightning/ambient audio. Keep server gameplay grip and client visuals driven by the same replicated state.
- **WBP_RunHUD:** velocity/gear, drift chain, score, pursuit meter, route marker, and input hints. Consume events; never poll every AI actor each frame.

## Playable prototype controls

Open `index.html` through the repository preview (or a static HTTP server). **W/A/S/D** or arrow keys drive, **Space** holds the e-brake for a drift, **Shift** boosts, and the weather control cycles heavy rain / light rain / dry night. On phones, use the on-screen steer and pedal controls. Pursuit heat cools while you stop drifting; a sufficiently hot tail can catch you. The run-end panel lets you restart with Enter or its button.
