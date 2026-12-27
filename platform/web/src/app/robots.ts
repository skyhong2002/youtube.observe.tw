import type {MetadataRoute} from 'next';
import {robotsPolicy} from '../../../shared/robots';

/** Discovery guidance only; authentication and authorization stay mandatory. */
export default function robots():MetadataRoute.Robots {
 return robotsPolicy;
}
