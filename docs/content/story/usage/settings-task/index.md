---
title: Settings Task
summary: Adjust scene, environment, lights, and material settings.
weight: 230
---

The Settings Task provides direct access to the parameters of each node in a scene. Use it to adjust scene settings,
model, light, and camera parameters.

1. Select the {{% button Settings %}} Task in the task bar.
2. In the navigator panel, select the node whose parameters you want to edit.
3. Adjust the parameters in the task panel.

![Settings Task](settings-task.jpg)

## Adjust movement in Fly and Walk modes

Select the scene node and open **Orbit Navigation** > **Navigation**. In **Fly** or **Walk** mode,
**MovementFactor** scales how far the camera pans or moves forward and backward. The default of `1`
keeps the usual distance based on the size of the visible models.

For a closer look at a detail in a large scene, set **MovementFactor** to `0.1` and press the Up arrow.
The camera moves one tenth as far. Use `2` to double the usual distance. The minimum is `0.001`.
Camera rotation and **Orbit** mode stay the same.

To keep the setting, capture the scene state with the **Capture** task and save the scene.
