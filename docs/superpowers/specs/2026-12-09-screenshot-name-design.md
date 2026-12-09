# A Screenshot Is Named After the Model

## Why

The app's own file browser opens a model by its path below the user's folder ("Models/Sub/bracket.stl"), and that path is the viewer's `filename`. A screenshot took its name from `filename` with the extension removed. A browser turns each "/" in a download's name into "_", so the file was "Models_Sub_bracket-screenshot-….png". The toast said "Screenshot saved as Models/Sub/bracket-screenshot-….png", which reads as a file saved into that Nextcloud folder. A screenshot is only downloaded.

## What changes

The screenshot's name starts with the model's own name, the last part of `filename` (`turntableModelName`), as Export, Turntable and the annotations file already do. The toast names the file that was downloaded.

## Approaches

Only one fits: every other name the viewer gives a file is already built from the last part of the path.
