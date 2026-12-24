<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

/**
 * Which of the files a model names may show in what is kept for everyone who can open it:
 * its thumbnail and its measurements. See CompanionAudience.
 */
enum CompanionReach: string
{
    /** None: some of those people may not see the files beside the model. */
    case None = 'none';

    /** Those in the model's folder and below it. */
    case Folder = 'folder';

    /** Any, also above the model's folder, which an OpenSCAD design can name. */
    case Any = 'any';
}
